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

guard arguments.count >= 2 else { fail("missing command") }

switch arguments[1] {
case "snapshot":
    guard arguments.count >= 3 else { fail("missing directory") }
    let directory = URL(fileURLWithPath: arguments[2], isDirectory: true)
    var manifest: [[[String: String]]] = []

    for (itemIndex, item) in (pasteboard.pasteboardItems ?? []).enumerated() {
        var entries: [[String: String]] = []
        for (typeIndex, type) in item.types.enumerated() {
            // Promised types have no data until the owner app provides it.
            guard let data = item.data(forType: type) else { continue }
            let file = "\(itemIndex)-\(typeIndex).bin"
            do {
                try data.write(to: directory.appendingPathComponent(file))
            } catch {
                fail("could not write \(file): \(error)")
            }
            entries.append(["type": type.rawValue, "file": file])
        }
        manifest.append(entries)
    }

    do {
        let json = try JSONSerialization.data(withJSONObject: manifest)
        try json.write(to: directory.appendingPathComponent("manifest.json"))
    } catch {
        fail("could not write the manifest: \(error)")
    }
    print(pasteboard.changeCount)

case "write-text":
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard let text = String(data: input, encoding: .utf8) else { fail("stdin is not UTF-8") }
    pasteboard.clearContents()
    pasteboard.setString(text, forType: .string)
    print(pasteboard.changeCount)

case "restore":
    guard arguments.count >= 4, let expected = Int(arguments[3]) else { fail("missing arguments") }
    if pasteboard.changeCount != expected {
        print("skipped")
        break
    }

    let directory = URL(fileURLWithPath: arguments[2], isDirectory: true)
    guard
        let json = try? Data(contentsOf: directory.appendingPathComponent("manifest.json")),
        let manifest = try? JSONSerialization.jsonObject(with: json) as? [[[String: String]]]
    else { fail("unreadable manifest") }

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

    pasteboard.clearContents()
    if !items.isEmpty {
        pasteboard.writeObjects(items)
    }
    print("restored")

default:
    fail("unknown command \(arguments[1])")
}
