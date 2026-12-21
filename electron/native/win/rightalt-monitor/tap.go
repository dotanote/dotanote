package main

// This file has no Windows calls so the tap rules can be tested on any
// platform.

const (
	vkLControl = 0xA2
	vkRMenu    = 0xA5

	// Windows reports the Ctrl it injects for AltGr with this scan code.
	fakeCtrlScan = 0x21D

	// A press longer than this is somebody holding AltGr or leaning on the key,
	// not tapping it. Keyboard autorepeat starts after 250 to 1000 ms, and a
	// deliberate tap is well under 300 ms, so 600 ms leaves slow typists room
	// without catching a pause in the middle of a combination.
	MaxTapMs = 600

	// Autorepeat refreshes a key that is really held, so one that has been
	// silent this long lost its release (the secure desktop and the lock screen
	// swallow key events) and must not block taps forever.
	StaleKeyMs = 2000
)

// Event is one key transition as the keyboard hook reports it.
type Event struct {
	Down bool
	VK   uint32
	Scan uint32
	// Time is in milliseconds and wraps around, so only differences are used.
	Time uint32
}

// Detector reports a tap of the right Alt key: pressed and released with no
// other key in between and none already held.
//
// On layouts with AltGr, Windows injects a left Ctrl down right before the
// right Alt down, with the same timestamp. That Ctrl is not the user's, so it
// is ignored; a Ctrl the user really holds is told apart because it was
// pressed earlier.
type Detector struct {
	held       map[uint32]uint32
	rightAlt   bool
	downAt     uint32
	dirty      bool
	pairedCtrl bool
}

func NewDetector() *Detector {
	return &Detector{held: map[uint32]uint32{}}
}

// Feed returns true when the event completes a tap.
func (d *Detector) Feed(e Event) bool {
	if e.VK == vkRMenu {
		if e.Down {
			d.pressRightAlt(e)
			return false
		}
		return d.releaseRightAlt(e)
	}

	if e.VK == vkLControl && (e.Scan == fakeCtrlScan || (d.rightAlt && d.pairedCtrl)) {
		return false
	}

	if e.Down {
		if d.rightAlt {
			d.dirty = true
		}
		d.held[e.VK] = e.Time
	} else {
		delete(d.held, e.VK)
	}

	return false
}

func (d *Detector) pressRightAlt(e Event) {
	// Autorepeat sends further downs for a key that is still held.
	if d.rightAlt {
		return
	}

	d.rightAlt = true
	d.downAt = e.Time
	d.dirty = false
	d.pairedCtrl = false

	if at, ok := d.held[vkLControl]; ok && at == e.Time {
		delete(d.held, vkLControl)
		d.pairedCtrl = true
	}

	for vk, at := range d.held {
		if e.Time-at > StaleKeyMs {
			delete(d.held, vk)
			continue
		}
		d.dirty = true
	}
}

func (d *Detector) releaseRightAlt(e Event) bool {
	if !d.rightAlt {
		return false
	}

	d.rightAlt = false
	d.pairedCtrl = false

	return !d.dirty && e.Time-d.downAt <= MaxTapMs
}

const (
	wmKeyDown    = 0x100
	wmKeyUp      = 0x101
	wmSysKeyDown = 0x104
	wmSysKeyUp   = 0x105
)

// isKeyDown maps a keyboard hook message; ok is false for anything else.
func isKeyDown(message uintptr) (down bool, ok bool) {
	switch message {
	case wmKeyDown, wmSysKeyDown:
		return true, true
	case wmKeyUp, wmSysKeyUp:
		return false, true
	}

	return false, false
}
