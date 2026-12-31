/**
 * Database-backed checks for binary artifacts, the 500-item ZIP limit on export
 * and the 50MB upload cap. Everything runs against a throw-away SQLite file and
 * data directory under the OS temp folder; ./data and dev.db are never touched.
 * Run with: npx tsx scripts/test-artifacts-binary.ts
 */
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";

const root = mkdtempSync(join(tmpdir(), "codepilot-artifacts-"));
process.env.CODEPILOT_DATA_DIR = join(root, "data");
process.env.DATABASE_URL = `file:${join(root, "test.db")}`;
execSync("npx prisma db push --skip-generate", { stdio: "ignore" });

/** Minimal files with the right magic bytes (enough for `sniffMime`, not real images). */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("IHDR", "ascii"), Buffer.alloc(16, 1)]);
const PNG2 = Buffer.concat([PNG, Buffer.from("changed")]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(12, 2)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom", "ascii"), Buffer.alloc(16, 3)]);

async function main() {
  // Imported after the environment is set: the data dir and the database URL are read at import time.
  const { db } = await import("../lib/db");
  const { deleteArtifact, getArtifactBinary, listVersions, restoreVersion, toArtifactRecord, updateArtifactContent, upsertArtifact } = await import("../lib/artifacts/storage");
  const { binaryArtifactDir, removeConversationArtifactFiles } = await import("../lib/artifacts/binary");
  const fromDataRelative = (await import("../lib/data-dir")).fromDataRelative;
  const { runToolCall } = await import("../lib/ai/toolHandler");
  const { buildExportDocument, buildExportZip, importConversation } = await import("../lib/conversations/export");
  const { buildProjectZip } = await import("../lib/workspace/export");
  const { MAX_UPLOAD_BYTES, MAX_UPLOAD_MESSAGE } = await import("../lib/upload/mimeDetect");
  const { POST: upload } = await import("../app/api/chat/upload/route");
  const tool = (args: Record<string, unknown>, conversationId: string) => runToolCall({ name: "create_artifact", arguments: JSON.stringify(args) }, conversationId);
  const fileBytes = (row: { binary: unknown }) => readFileSync(fromDataRelative((row as { binary: { path: string } }).binary.path));

  try {
    const conversation = await db.conversation.create({ data: { title: "Binary artifacts", model: "test-model" } });
    const cid = conversation.id;
  
    // --- storage: the bytes go to disk, the row only keeps a reference -------------------------------
    const created = await upsertArtifact({ conversationId: cid, name: "logo.png", content: "", data: PNG, source: "llm" });
    assert.equal(created.created, true);
    assert.equal(created.artifact.content, "", "the row does not hold the bytes as text");
    assert.equal(created.artifact.kind, "image");
    assert.equal(created.artifact.language, "png", "language is derived from the file name");
    assert.ok(created.artifact.binary, "the row references the file");
    assert.deepEqual(fileBytes(created.artifact), PNG, "the file on disk holds the original bytes");
    const record = toArtifactRecord(created.artifact);
    assert.equal(record.size, PNG.length);
    assert.equal(record.binary?.url, `/api/artifacts/${record.id}/raw`);
    assert.equal(record.binary?.mimeType, "image/png");
  
    const again = await upsertArtifact({ conversationId: cid, name: "logo.png", content: "", data: PNG, source: "llm" });
    assert.equal(again.created, false, "the same bytes update the existing artifact");
    assert.equal(again.artifact.id, created.artifact.id);
    assert.equal(again.artifact._count.versions, 0, "identical bytes do not create a version");
  
    const changed = await upsertArtifact({ conversationId: cid, name: "logo.png", content: "", data: PNG2, source: "llm" });
    assert.equal(changed.artifact._count.versions, 1, "new bytes archive the previous file as a version");
    assert.deepEqual(fileBytes(changed.artifact), PNG2);
    const history = await listVersions(created.artifact.id);
    assert.equal(history.versions[0].binary?.mimeType, "image/png", "the archived version points at the old file");
    assert.ok(history.versions[0].binary?.url.includes(`/versions/${history.versions[0].id}/raw`));
    assert.equal(history.versions[0].content, "");
  
    const asText = await upsertArtifact({ conversationId: cid, name: "logo.png", content: "not an image", source: "user" });
    assert.equal(asText.artifact.binary, null, "text replaces the binary file");
    assert.equal(asText.artifact.content, "not an image");
    assert.equal(asText.artifact._count.versions, 2);
  
    const restored = await restoreVersion(created.artifact.id, history.versions[0].id);
    assert.deepEqual(fileBytes(restored), PNG, "restoring the binary version brings the original bytes back");
    assert.equal(restored.content, "");
    assert.equal(restored._count.versions, 3, "restoring archives the text as a version");
  
    await updateArtifactContent(created.artifact.id, "edited by hand");
    const afterEdit = await db.artifact.findUniqueOrThrow({ where: { id: created.artifact.id } });
    assert.equal(afterEdit.binary, null);
    assert.equal(afterEdit.content, "edited by hand");
  
    const served = await getArtifactBinary(created.artifact.id).catch((err: Error) => err);
    assert.ok(served instanceof Error && served.message.includes("no binary file"), "a text artifact has no raw file");
  
    // Versions so far: the first PNG (replaced by PNG2), PNG2 (replaced by text) and the restored PNG (replaced by the edit); one text version in between.
    const versionsBefore = await db.artifactVersion.findMany({ where: { artifactId: created.artifact.id } });
    const paths = versionsBefore.map((v) => (v.binary as { path: string } | null)?.path).filter((p): p is string => Boolean(p));
    assert.equal(versionsBefore.length, 4, "every change archived a version");
    assert.equal(paths.length, 3, "three archived binary versions");
    assert.equal(new Set(paths).size, 3, "each version keeps its own file");
    for (const p of paths) assert.ok(existsSync(fromDataRelative(p)), "the archived file exists before the delete");
    await deleteArtifact(created.artifact.id);
    for (const p of paths) assert.equal(existsSync(fromDataRelative(p)), false, "deleting the artifact removes its version files");
    assert.deepEqual(await db.artifact.findMany({ where: { conversationId: cid } }), [], "and the row");
  
    // --- the tool: base64, raw bytes, bad input and read_artifact --------------------------------------
    const viaBase64 = await tool({ name: "pic.jpg", content: JPG.toString("base64"), encoding: "base64" }, cid);
    assert.equal(JSON.parse(viaBase64.content).ok, true, viaBase64.content);
    assert.equal(viaBase64.artifact?.kind, "image");
    assert.equal(JSON.parse(viaBase64.content).binary.size, JPG.length);
  
    const viaBytes = await tool({ name: "clip.mp4", bytes: [...MP4] }, cid);
    assert.equal(JSON.parse(viaBytes.content).ok, true, viaBytes.content);
    assert.equal(viaBytes.artifact?.kind, "video", "MP4 artifacts are videos");
  
    const viaDataUrl = await tool({ name: "icon.png", content: `data:image/png;base64,${PNG.toString("base64")}` }, cid);
    assert.equal(JSON.parse(viaDataUrl.content).ok, true, viaDataUrl.content);
  
    const badBytes = await tool({ name: "fake.png", content: Buffer.from("not a png").toString("base64"), encoding: "base64" }, cid);
    assert.equal(JSON.parse(badBytes.content).ok, false);
    assert.ok(JSON.parse(badBytes.content).error.includes("does not look like"), badBytes.content);
    assert.equal(badBytes.artifact, undefined, "a rejected call saves nothing");
  
    const wrongType = await tool({ name: "tune.mp3", content: MP4.toString("base64"), encoding: "base64" }, cid);
    assert.equal(JSON.parse(wrongType.content).ok, false, "only PNG, JPG and MP4 can be binary");
  
    const asTextTool = await tool({ name: "notes.txt", content: "just text", encoding: "utf8" }, cid);
    assert.equal(JSON.parse(asTextTool.content).ok, true, asTextTool.content);
  
    const readBinary = await runToolCall({ name: "read_artifact", arguments: JSON.stringify({ name: "pic.jpg" }) }, cid);
    const readBody = JSON.parse(readBinary.content);
    assert.equal(readBody.binary.mimeType, "image/jpeg");
    assert.equal(readBody.content, undefined, "the bytes are never handed back as text");
    const readText = JSON.parse((await runToolCall({ name: "read_artifact", arguments: JSON.stringify({ name: "notes.txt" }) }, cid)).content);
    assert.equal(readText.content, "just text");
  
    // --- export / import: real bytes in the ZIP, base64 in the JSON ------------------------------------
    const doc = await buildExportDocument(cid);
    const pic = doc.artifacts.find((a) => a.path === "/pic.jpg")!;
    assert.equal(pic.encoding, "base64");
    assert.equal(pic.mimeType, "image/jpeg");
    assert.equal(Buffer.from(pic.content, "base64").equals(JPG), true, "the JSON carries the exact bytes");
    assert.equal(doc.artifacts.find((a) => a.path === "/notes.txt")!.encoding, undefined);
  
    const zip = new AdmZip(await buildExportZip(cid));
    assert.equal(zip.getEntry("artifacts/pic.jpg")!.getData().equals(JPG), true, "the ZIP holds the real bytes");
    assert.equal(zip.getEntry("artifacts/clip.mp4")!.getData().equals(MP4), true);
    assert.equal(zip.getEntry("artifacts/notes.txt")!.getData().toString(), "just text");
  
    const imported = await importConversation(doc);
    assert.equal(imported.artifacts, 4, "every artifact survives the import");
    const importedPic = await db.artifact.findFirstOrThrow({ where: { conversationId: imported.conversationId, path: "/pic.jpg" } });
    assert.deepEqual(fileBytes(importedPic), JPG, "the imported binary artifact is a file again");
  
    // --- ZIP item limit on the project export ----------------------------------------------------------
    const project = await db.conversation.create({ data: { title: "Big project", model: "test-model" } });
    await db.project.create({ data: { conversationId: project.id, name: "Big", template: "static" } });
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ conversationId: project.id, path: `src/f${i}.txt`, content: "x", language: "text" }));
    await db.workspaceFile.createMany({ data: rows(499) });
    const ok = await buildProjectZip(project.id);
    assert.equal(ok.fileCount, 500, "499 files + README = 500 items, still allowed");
    assert.equal(new AdmZip(ok.buffer).getEntries().length, 500);
    await db.workspaceFile.createMany({ data: [{ conversationId: project.id, path: "src/f499.txt", content: "x", language: "text" }] });
    await assert.rejects(buildProjectZip(project.id), (err: Error & { code?: string; status?: number }) => err.message === "zip melebihi batas 500 item" && err.code === "ZIP_TOO_LARGE" && err.status === 400, "501 items abort the export");
  
    // --- conversation deletion removes the artifact files ----------------------------------------------
    const dir = binaryArtifactDir(imported.conversationId);
    assert.ok(existsSync(dir), "binary files live under data/artifacts/<conversationId>");
    await db.conversation.delete({ where: { id: imported.conversationId } });
    removeConversationArtifactFiles(imported.conversationId);
    assert.equal(existsSync(dir), false, "deleting the conversation removes its artifact files");
  
    // --- upload cap --------------------------------------------------------------------------------------
    const uploadFile = async (name: string, bytes: Buffer, type = "video/mp4") => {
      const form = new FormData();
      form.set("file", new File([new Uint8Array(bytes)], name, { type }));
      return upload(new Request("http://localhost/api/chat/upload", { method: "POST", body: form }));
    };
    const small = await uploadFile("small.mp4", MP4);
    assert.equal(small.status, 201, "a small file is stored");
  
    const exact = await uploadFile("exact.mp4", Buffer.alloc(MAX_UPLOAD_BYTES));
    assert.equal(exact.status, 400, "exactly 50MB passes the size cap (and is then rejected by the format check)");
    assert.ok((await exact.json()).message.includes("does not look like"));
  
    const tooBig = await uploadFile("big.mp4", Buffer.alloc(MAX_UPLOAD_BYTES + 1));
    assert.equal(tooBig.status, 413);
    assert.deepEqual(await tooBig.json(), { error: "FILE_TOO_LARGE", message: "file melebihi batas 50MB" });
    assert.equal(MAX_UPLOAD_MESSAGE, "file melebihi batas 50MB");
  
    console.log("Binary artifacts (DB): file on disk, idempotent upsert, versions, restore, text overwrite, delete cleanup -> PASS");
    console.log("create_artifact (tool): base64 / bytes / data URL, rejected input, read_artifact -> PASS");
    console.log("Export/import: real bytes in ZIP, base64 in JSON, binary restored on import -> PASS");
    console.log("Project ZIP: 500 items ok, 501 -> \"zip melebihi batas 500 item\" -> PASS");
    console.log("Upload: 50MB cap -> 413 \"file melebihi batas 50MB\" -> PASS");
    console.log("\nAll artifact checks passed.");
  } finally {
    await db.$disconnect();
    rmSync(root, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
