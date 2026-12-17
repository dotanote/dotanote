import Cocoa
import ApplicationServices

// Reports Fn presses on stdout, one line per event. All tap logic lives in the
// Electron process; this only forwards what macOS says.

setvbuf(stdout, nil, _IOLBF, 0)

func emit(_ line: String) {
    print(line)
    fflush(stdout)
}

let otherModifiers: NSEvent.ModifierFlags = [.shift, .control, .option, .command, .capsLock]
var previousFlags: NSEvent.ModifierFlags = []

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

NSEvent.addGlobalMonitorForEvents(matching: [.flagsChanged, .keyDown]) { event in
    if event.type == .keyDown {
        emit("key")
        return
    }

    let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
    let changed = flags.symmetricDifference(previousFlags)
    previousFlags = flags

    let fnChanged = changed.contains(.function)
    let fnDown = flags.contains(.function)
    let othersChanged = !changed.intersection(otherModifiers).isEmpty

    // When both change at once, the order decides whether the press counts as
    // a tap: another modifier must land inside the Fn press, not outside it.
    // A modifier already held when Fn goes down makes it a chord, not a tap.
    let heldBeforeFn = fnChanged && fnDown && !flags.intersection(otherModifiers).isEmpty

    if fnChanged && fnDown { emit("fn-down") }
    if othersChanged || heldBeforeFn { emit("other-modifier") }
    if fnChanged && !fnDown { emit("fn-up") }
}

emit("ready trusted=\(AXIsProcessTrusted())")

// The parent keeps stdin open; when it dies the pipe closes and so does this.
DispatchQueue.global().async {
    while readLine() != nil {}
    exit(0)
}

app.run()
