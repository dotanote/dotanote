//go:build windows

// Reports taps of the right Alt key on stdout, one line per event, the way the
// macOS Fn helper does. The tap rules live in tap.go; this only forwards what
// the keyboard hook sees.
package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"runtime"
	"syscall"
	"unsafe"
)

const whKeyboardLL = 13

var (
	user32                  = syscall.NewLazyDLL("user32.dll")
	procSetWindowsHookExW   = user32.NewProc("SetWindowsHookExW")
	procCallNextHookEx      = user32.NewProc("CallNextHookEx")
	procGetMessageW         = user32.NewProc("GetMessageW")
	procUnhookWindowsHookEx = user32.NewProc("UnhookWindowsHookEx")
)

type kbdllhookstruct struct {
	vkCode      uint32
	scanCode    uint32
	flags       uint32
	time        uint32
	dwExtraInfo uintptr
}

type point struct {
	x, y int32
}

type msg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
}

var (
	detector = NewDetector()
	// The hook has to return quickly or Windows drops it, so a slow reader of
	// stdout must never hold the keyboard up.
	lines = make(chan string, 16)
)

func emit(line string) {
	select {
	case lines <- line:
	default:
	}
}

func hookProc(nCode uintptr, wParam uintptr, lParam uintptr) uintptr {
	// nCode is a 32-bit int; negative values must be passed on untouched.
	if int32(nCode) >= 0 {
		if down, ok := isKeyDown(wParam); ok {
			// lParam is a pointer owned by Windows for the duration of this call.
			info := *(**kbdllhookstruct)(unsafe.Pointer(&lParam))
			event := Event{Down: down, VK: info.vkCode, Scan: info.scanCode, Time: info.time}
			if detector.Feed(event) {
				emit("tap")
			}
		}
	}

	next, _, _ := procCallNextHookEx.Call(0, nCode, wParam, lParam)

	return next
}

func main() {
	// A hook is delivered on the thread that installed it, and only while that
	// thread pumps messages.
	runtime.LockOSThread()

	out := bufio.NewWriter(os.Stdout)

	hook, _, err := procSetWindowsHookExW.Call(whKeyboardLL, syscall.NewCallback(hookProc), 0, 0)
	if hook == 0 {
		fmt.Fprintln(os.Stderr, "SetWindowsHookExW failed:", err)
		os.Exit(1)
	}
	defer procUnhookWindowsHookEx.Call(hook)

	go func() {
		for line := range lines {
			fmt.Fprintln(out, line)
			out.Flush()
		}
	}()

	// The key is never swallowed, so AltGr keeps typing; "trusted" only exists
	// for the macOS Accessibility permission and is always true here.
	emit("ready trusted=true")

	// The parent keeps stdin open; when it dies the pipe closes and so does this.
	go func() {
		io.Copy(io.Discard, os.Stdin)
		os.Exit(0)
	}()

	var m msg
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		// 0 is WM_QUIT and -1 is an error; either ends the loop.
		if int32(ret) <= 0 {
			return
		}
	}
}
