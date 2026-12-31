/**
 * ZIP creation with an item budget.
 *
 * Every archive the app builds for download (project export, skill export,
 * conversation export) goes through `ZipBuilder`. It counts the files as they
 * are added and aborts with `ZIP_TOO_LARGE` as soon as the budget is exceeded,
 * so a project with too many files is rejected before the archive is
 * serialised:
 *
 *   zip melebihi batas 500 item
 *
 * Reading an archive that enters the system is a different concern; see
 * `inspectZip` in ./inspect.ts for the extraction-side limits.
 */
import AdmZip from "adm-zip";
import { AppError } from "@/lib/errors";

/** A zip may hold at most this many files; the 501st aborts the build. */
export const ZIP_MAX_ITEMS = 500;
export const ZIP_MAX_ITEMS_MESSAGE = `zip melebihi batas ${ZIP_MAX_ITEMS} item`;

/** Throw when an archive would hold more than `ZIP_MAX_ITEMS` files. */
export function assertZipItemCount(count: number): void {
  if (count > ZIP_MAX_ITEMS) {
    throw new AppError("ZIP_TOO_LARGE", ZIP_MAX_ITEMS_MESSAGE, { details: { limit: ZIP_MAX_ITEMS, count } });
  }
}

export class ZipBuilder {
  private readonly zip = new AdmZip();
  private count = 0;

  /** Number of files added so far. */
  get itemCount(): number {
    return this.count;
  }

  addFile(path: string, data: Buffer): this {
    assertZipItemCount(this.count + 1);
    this.zip.addFile(path, data);
    this.count += 1;
    return this;
  }

  /** Serialise the archive. The item budget is checked again in case the count was bypassed. */
  toBuffer(): Buffer {
    assertZipItemCount(this.count);
    assertZipItemCount(this.zip.getEntries().length);
    return this.zip.toBuffer();
  }
}
