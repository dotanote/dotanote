import Cocoa

// One-shot pasteboard commands for the paste flow:
//   snapshot <dir>                 save every item and type, print the change count
//   write-text                     replace the pasteboard with the text on stdin, print the change count
//   restore <dir> <changeCount>    put the snapshot back only if nobody wrote since <changeCount>
//   paste [--pid <pid>]            send Cmd+V; prints pasted | no-accessibility | error:<reason>
//                                  exit 0 pasted, 2 no-accessibility, 1 error
//   frontmost                      print "<pid> <bundle id>" of the frontmost app (exit 1 and "none" if there is none)
//   activate --pid <pid>           bring that app to the front; prints active | gone | timeout
//                                  exit 0 active, 3 gone, 4 timeout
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

/// The value after a flag such as --pid, if present and numeric.
func pidArgument() -> pid_t? {
    guard let index = arguments.firstIndex(of: "--pid"), index + 1 < arguments.count else { return nil }
    return pid_t(arguments[index + 1])
}

func isRunning(_ pid: pid_t) -> Bool {
    guard let app = NSRunningApplication(processIdentifier: pid) else { return false }
    return !app.isTerminated
}

/// Lets AppKit refresh its view of the frontmost app, which a command-line
/// process without an event loop would otherwise never see change.
func frontmostPid(pumping seconds: TimeInterval) -> pid_t? {
    RunLoop.current.run(until: Date(timeIntervalSinceNow: seconds))
    return NSWorkspace.shared.frontmostApplication?.processIdentifier
}

func finish(_ line: String, code: Int32) -> Never {
    print(line)
    exit(code)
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

case "frontmost":
    guard let app = NSWorkspace.shared.frontmostApplication else { finish("none", code: 1) }
    print("\(app.processIdentifier) \(app.bundleIdentifier ?? "")")

case "activate":
    guard let pid = pidArgument() else { fail("missing --pid") }
    guard isRunning(pid), let app = NSRunningApplication(processIdentifier: pid) else {
        finish("gone", code: 3)
    }

    app.activate(options: [])
    let deadline = Date(timeIntervalSinceNow: 0.3)
    while Date() < deadline {
        if frontmostPid(pumping: 0.02) == pid { finish("active", code: 0) }
        if !isRunning(pid) { finish("gone", code: 3) }
    }
    if frontmostPid(pumping: 0) == pid { finish("active", code: 0) }
    finish("timeout", code: 4)

case "paste":
    // Posting a key event needs only Accessibility, unlike System Events,
    // which also asks for Automation consent and can wait on it for ever.
    guard AXIsProcessTrusted() else { finish("no-accessibility", code: 2) }

    let pid = pidArgument()
    if let pid = pid {
        guard isRunning(pid) else { finish("error:target-gone", code: 1) }
        // The event goes through the HID tap, like a real key press, because
        // some apps (Chromium, terminals) ignore events addressed to a
        // process. The pid is only a guard so Cmd+V never lands in an app
        // that took the focus after the caller activated its target.
        guard frontmostPid(pumping: 0) == pid else { finish("error:target-not-frontmost", code: 1) }
    }

    let keyCodeV: CGKeyCode = 0x09
    let source = CGEventSource(stateID: .combinedSessionState)
    guard
        let down = CGEvent(keyboardEventSource: source, virtualKey: keyCodeV, keyDown: true),
        let up = CGEvent(keyboardEventSource: source, virtualKey: keyCodeV, keyDown: false)
    else { finish("error:event-creation-failed", code: 1) }

    // Explicit flags, so a key the user still holds cannot turn this into
    // another shortcut.
    down.flags = .maskCommand
    up.flags = .maskCommand
    down.post(tap: .cghidEventTap)
    usleep(10_000)
    up.post(tap: .cghidEventTap)
    print("pasted")

default:
    fail("unknown command \(arguments[1])")
}
