import { env } from "../../env.js";

/**
 * Malware / content scan (Workstream C). This is a pluggable seam: the built-in
 * `signature` scanner performs deterministic signature checks (the EICAR test
 * string and native-executable magic) that a real antivirus or a cloud scanning
 * provider would supersede. It is deliberately conservative — it never claims a
 * file is clean when it cannot inspect it.
 */

export type ScanStatus = "CLEAN" | "INFECTED" | "FAILED" | "SKIPPED";

export interface ScanResult {
  status: ScanStatus;
  detail?: string;
}

export interface Scanner {
  readonly name: string;
  scan(buffer: Buffer, meta: { fileName: string; mimeType: string }): Promise<ScanResult>;
}

/** The industry-standard antivirus test string; a real AV must flag it. */
const EICAR =
  "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

function hasExecutableMagic(buffer: Buffer): string | null {
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) return "Windows PE (MZ)";
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer.subarray(1, 4).toString("latin1") === "ELF"
  ) {
    return "ELF executable";
  }
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString("latin1") === "\xcf\xfa\xed\xfe") {
    return "Mach-O executable";
  }
  return null;
}

const signatureScanner: Scanner = {
  name: "signature",
  async scan(buffer): Promise<ScanResult> {
    const text = buffer.subarray(0, 8192).toString("latin1");
    if (text.includes(EICAR)) {
      return { status: "INFECTED", detail: "EICAR test signature detected" };
    }
    const magic = hasExecutableMagic(buffer);
    if (magic) return { status: "INFECTED", detail: `executable signature detected: ${magic}` };
    return { status: "CLEAN" };
  },
};

const noopScanner: Scanner = {
  name: "none",
  async scan(): Promise<ScanResult> {
    return { status: "SKIPPED", detail: "scanning disabled (STORAGE_SCANNER=none)" };
  },
};

export function getScanner(): Scanner {
  return env.STORAGE_SCANNER === "none" ? noopScanner : signatureScanner;
}
