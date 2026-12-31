/**
 * Minimal typings for adm-zip 0.5 (the package ships no .d.ts).
 * Only the members CodePilot uses are declared.
 */
declare module "adm-zip" {
  export interface AdmZipEntryHeader {
    /** External file attributes; Unix mode lives in the high 16 bits when `platform` is 3 (Unix). */
    attr: number;
    platform?: number;
    flags: number;
    method: number;
    compressedSize: number;
    size: number;
  }

  export interface IZipEntry {
    entryName: string;
    name: string;
    isDirectory: boolean;
    header: AdmZipEntryHeader;
    attr: number;
    size: number;
    compressedSize: number;
    getData(): Buffer;
    setData(data: Buffer | string): void;
  }

  class AdmZip {
    constructor(filePathOrData?: string | Buffer);
    getEntries(): IZipEntry[];
    getEntry(name: string): IZipEntry | null;
    readFile(entry: string | IZipEntry): Buffer | null;
    addFile(entryName: string, data: Buffer, comment?: string, attr?: number): void;
    addLocalFolder(localPath: string, zipPath?: string): void;
    toBuffer(): Buffer;
    writeZip(path: string): void;
    extractAllTo(targetPath: string, overwrite?: boolean): void;
    get comment(): string;
    set comment(value: string);
  }

  export = AdmZip;
}
