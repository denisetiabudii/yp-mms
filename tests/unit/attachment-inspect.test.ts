import { describe, expect, it } from "vitest";

import { INSPECTABLE, inspectContent } from "@/lib/attachments/inspect";
import { DEFAULT_LIMITS } from "@/lib/attachments/model";

const bytes = (...parts: (string | number[])[]) => Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? Array.from(p, (c) => c.charCodeAt(0) & 0xff) : p)));
const JPG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
/** Satu entri daftar pusat ZIP dengan nama yang diberikan. */
const entry = (name: string) => [0x50, 0x4b, 0x01, 0x02, ...new Array<number>(24).fill(0), name.length, 0, ...new Array<number>(16).fill(0), ...Array.from(name, (c) => c.charCodeAt(0))];
const utf16 = (text: string) => Array.from(text).map((c) => `${c}\0`).join("");

describe("attachment content inspection (upload attacks)", () => {
  it("every type allowed by default can be inspected", () => {
    for (const ext of DEFAULT_LIMITS.allowed) expect(INSPECTABLE, ext).toContain(ext);
  });

  it.each([
    ["jpg", "jpg", bytes(JPG, "JFIF\0 pixels")],
    ["png", "png", bytes(PNG, "IHDR")],
    ["pdf", "pdf", bytes("%PDF-1.7\n1 0 obj << /Type /Catalog >>")],
    ["docx", "docx", bytes(ZIP, "[Content_Types].xml word/document.xml")],
    ["old Word file without macros", "doc", bytes(OLE, utf16("WordDocument"))],
    ["OpenDocument file", "odt", bytes(ZIP, "mimetypeapplication/vnd.oasis.opendocument.text content.xml")],
    ["plain RTF", "rtf", bytes("{\\rtf1 Notulen}")],
    ["zip of documents", "zip", bytes(ZIP, entry("laporan.pdf"), entry("foto.jpg"))],
    ["mp3", "mp3", bytes("ID3 audio")],
    ["plain text that mentions code", "txt", bytes("Catatan: tag <script> dibahas dalam rapat.")],
  ])("accepts a real %s", (_name, ext, content) => {
    expect(inspectContent(ext, content)).toEqual({ ok: true });
  });

  it.each([
    ["PHP code named .jpg", "jpg", bytes("<?php system($_GET['c']); ?>")],
    ["HTML page named .jpg", "jpg", bytes("<html><script>alert(1)</script></html>")],
    ["Windows program named .jpg", "jpg", bytes("MZ\x90\0this program cannot")],
    ["Linux program named .png", "png", bytes([0x7f], "ELF\x02\x01")],
    ["shell script named .txt", "txt", bytes("#!/bin/sh\nrm -rf /")],
    ["polyglot: real jpg header followed by PHP", "jpg", bytes(JPG, "....<?php echo 1; ?>")],
    ["polyglot: real png header followed by a script tag", "png", bytes(PNG, "IHDR<script>fetch('//x')</script>")],
    ["image tag with an event handler hidden in a jpg", "jpg", bytes(JPG, '<img src=x onerror="steal()">')],
    ["SVG renamed to .png", "png", bytes("<svg onload=alert(1)>")],
    ["png renamed to .jpg", "jpg", bytes(PNG, "IHDR")],
    ["PDF with JavaScript", "pdf", bytes("%PDF-1.7\n<< /S /JavaScript /JS (app.alert(1)) >>")],
    ["PDF that launches a program", "pdf", bytes("%PDF-1.7\n<< /S /Launch /F (cmd.exe) >>")],
    ["PDF with an embedded file", "pdf", bytes("%PDF-1.7\n<< /Type /EmbeddedFile >>")],
    ["Office document with macros", "docx", bytes(ZIP, "[Content_Types].xml word/vbaProject.bin")],
    ["old Word file with macros", "doc", bytes(OLE, utf16("Macros"), utf16("VBA"))],
    ["OpenDocument with macros", "odt", bytes(ZIP, "mimetypeapplication/vnd.oasis.opendocument.text Basic/Module1.xml")],
    ["RTF with an embedded object", "rtf", bytes("{\\rtf1 {\\object\\objdata 0105}}")],
    ["zip holding a program", "zip", bytes(ZIP, entry("laporan.pdf"), entry("update.exe"))],
    ["zip inside a zip", "zip", bytes(ZIP, entry("dalam.zip"))],
    ["zip renamed to .docx", "docx", bytes(ZIP, "payload.exe")],
    ["script hidden in an mp3", "mp3", bytes("ID3<script>x</script>")],
    ["HTML named .txt", "txt", bytes("<!DOCTYPE html><body>phishing</body>")],
    ["empty file", "pdf", new Uint8Array()],
    ["a type that cannot be inspected", "dat", bytes("data")],
    ["an HTML file", "html", bytes("<p>x</p>")],
    ["an SVG file", "svg", bytes("<svg></svg>")],
    ["a file without an extension", "", bytes("hello")],
    ["a name that matches an object property", "constructor", bytes("x")],
  ])("rejects %s", (_name, ext, content) => {
    expect(inspectContent(ext, content).ok).toBe(false);
  });
});
