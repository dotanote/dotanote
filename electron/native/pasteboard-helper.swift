import Cocoa

// One-shot pasteboard commands for the paste flow:
//   snapshot <dir>                 save every item and type, print the change count
//   write-text                     replace the pasteboard with the text on stdin, print the change count
//   restore <dir> <changeCount>    put the snapshot back only if nobody wrote since <changeCount>
// DOTANOTE_PASTEBOARD selects a named pasteboard so tests never touch the real one.

let environment = ProcessInfo.processInfo.environment
let pasteboard: NSPasteboard = environment["DOTANOTE_PASTEBOARD"].map {
    NSPasteboard(name: NSPasteboard.Name($0))
} ?? NSPasteboard.general

let arguments = CommandLine.arguments

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

let privateFile: [FileAttributeKey: Any] = [.posixPermissions: 0o600]

/// The snapshot can hold passwords and other private clipboard content, so it
/// is removed on every way out and never readable by other users meanwhile.
func discardSnapshot(_ directory: URL) {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
    for name in names where name == "manifest.json" || name.hasSuffix(".bin") {
        try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
    }
}

func fail(_ message: String, discarding directory: URL) -> Never {
    discardSnapshot(directory)
    fail(message)
}

guard arguments.count >= 2 else { fail("missing command") }

switch arguments[1] {
case "snapshot":
    guard arguments.count >= 3 else { fail("missing directory") }
    let directory = URL(fileURLWithPath: arguments[2], isDirectory: true)
    var manifest: [[[String: String]]] = []

    try? FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)

    for (itemIndex, item) in (pasteboard.pasteboardItems ?? []).enumerated() {
        var entries: [[String: String]] = []
        for (typeIndex, type) in item.types.enumerated() {
            // Promised types have no data until the owner app provides it.
            guard let data = item.data(forType: type) else { continue }
            let file = "\(itemIndex)-\(typeIndex).bin"
            let target = directory.appendingPathComponent(file)
            if !FileManager.default.createFile(atPath: target.path, contents: data, attributes: privateFile) {
                fail("could not write \(file)", discarding: directory)
            }
            entries.append(["type": type.rawValue, "file": file])
        }
        manifest.append(entries)
    }

    guard
        let json = try? JSONSerialization.data(withJSONObject: manifest),
        FileManager.default.createFile(
            atPath: directory.appendingPathComponent("manifest.json").path,
            contents: json,
            attributes: privateFile
        )
    else { fail("could not write the manifest", discarding: directory) }
    print(pasteboard.changeCount)

case "write-text":
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard let text = String(data: input, encoding: .utf8) else { fail("stdin is not UTF-8") }
    pasteboard.clearContents()
    pasteboard.setString(text, forType: .string)
    print(pasteboard.changeCount)

case "restore":
    guard arguments.count >= 4, let expected = Int(arguments[3]) else { fail("missing arguments") }

    let directory = URL(fileURLWithPath: arguments[2], isDirectory: true)
    guard
        let json = try? Data(contentsOf: directory.appendingPathComponent("manifest.json")),
        let manifest = try? JSONSerialization.jsonObject(with: json) as? [[[String: String]]]
    else { fail("unreadable manifest", discarding: directory) }

    // Everything is read into memory first so the files can go before the
    // pasteboard is touched, whichever way this command ends.
    var items: [NSPasteboardItem] = []
    for entries in manifest {
        let item = NSPasteboardItem()
        for entry in entries {
            guard
                let type = entry["type"], let file = entry["file"],
                let data = try? Data(contentsOf: directory.appendingPathComponent(file))
            else { continue }
            item.setData(data, forType: NSPasteboard.PasteboardType(type))
        }
        items.append(item)
    }
    discardSnapshot(directory)

    if pasteboard.changeCount != expected {
        print("skipped")
        break
    }

    pasteboard.clearContents()
    if !items.isEmpty {
        pasteboard.writeObjects(items)
    }
    print("restored")

default:
    fail("unknown command \(arguments[1])")
}
