package main

import "testing"

const (
	vkLShift = 0xA0
	vkLMenu  = 0xA4
	vkA      = 0x41
	vkTwo    = 0x32
)

func down(vk, scan, at uint32) Event { return Event{Down: true, VK: vk, Scan: scan, Time: at} }
func up(vk, scan, at uint32) Event   { return Event{Down: false, VK: vk, Scan: scan, Time: at} }

// feedAll returns the indexes of the events that completed a tap.
func feedAll(events ...Event) []int {
	d := NewDetector()
	var taps []int
	for i, e := range events {
		if d.Feed(e) {
			taps = append(taps, i)
		}
	}
	return taps
}

func expectTaps(t *testing.T, got []int, want ...int) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("taps at %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("taps at %v, want %v", got, want)
		}
	}
}

func TestCleanTapReportsOnRelease(t *testing.T) {
	expectTaps(t, feedAll(down(vkRMenu, 0x38, 1000), up(vkRMenu, 0x38, 1100)), 1)
}

func TestEveryTapOfASequenceCounts(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkRMenu, 0x38, 1000), up(vkRMenu, 0x38, 1090),
		down(vkRMenu, 0x38, 2000), up(vkRMenu, 0x38, 2080),
	), 1, 3)
}

func TestReleaseWithoutPressIsNotATap(t *testing.T) {
	expectTaps(t, feedAll(up(vkRMenu, 0x38, 1000)))
}

func TestOtherKeysAloneAreNotTaps(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkLMenu, 0x38, 1000), up(vkLMenu, 0x38, 1050),
		down(vkLControl, 0x1D, 2000), up(vkLControl, 0x1D, 2050),
	))
}

func TestKeyPressedInsideThePressCancelsTheTap(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkRMenu, 0x38, 1000),
		down(vkA, 0x1E, 1020), up(vkA, 0x1E, 1050),
		up(vkRMenu, 0x38, 1100),
	))
}

func TestKeyAlreadyHeldWhenTheKeyGoesDownCancelsTheTap(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkA, 0x1E, 900),
		down(vkRMenu, 0x38, 1000), up(vkRMenu, 0x38, 1050),
	))
}

func TestShiftHeldBeforeCancelsTheTap(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkLShift, 0x2A, 900),
		down(vkRMenu, 0x38, 1000), up(vkRMenu, 0x38, 1050),
	))
}

func TestLeftAltHeldBeforeCancelsTheTap(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkLMenu, 0x38, 900),
		down(vkRMenu, 0x38, 1000), up(vkRMenu, 0x38, 1050),
	))
}

func TestAltGrTypingACharacterIsNotATap(t *testing.T) {
	// AltGr + 2 types @ on a Spanish layout; Windows injects a Ctrl first.
	expectTaps(t, feedAll(
		down(vkLControl, fakeCtrlScan, 1000),
		down(vkRMenu, 0x38, 1000),
		down(vkTwo, 0x03, 1100), up(vkTwo, 0x03, 1150),
		up(vkLControl, fakeCtrlScan, 1200),
		up(vkRMenu, 0x38, 1200),
	))
}

func TestAltGrAloneIsATapWhateverTheReleaseOrder(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkLControl, fakeCtrlScan, 1000),
		down(vkRMenu, 0x38, 1000),
		up(vkLControl, fakeCtrlScan, 1100),
		up(vkRMenu, 0x38, 1100),
	), 3)

	expectTaps(t, feedAll(
		down(vkLControl, fakeCtrlScan, 1000),
		down(vkRMenu, 0x38, 1000),
		up(vkRMenu, 0x38, 1100),
		up(vkLControl, fakeCtrlScan, 1100),
	), 2)
}

func TestInjectedCtrlWithTheSameTimestampIsRecognisedWithoutTheScanCode(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkLControl, 0x1D, 1000),
		down(vkRMenu, 0x38, 1000),
		up(vkLControl, 0x1D, 1100),
		up(vkRMenu, 0x38, 1100),
	), 3)
}

func TestInjectedCtrlDoesNotHideAKeyTypedWithAltGr(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkLControl, 0x1D, 1000),
		down(vkRMenu, 0x38, 1000),
		down(vkTwo, 0x03, 1100), up(vkTwo, 0x03, 1150),
		up(vkLControl, 0x1D, 1200),
		up(vkRMenu, 0x38, 1200),
	))
}

func TestAfterAnAltGrTapAnInjectedCtrlReleaseDoesNotLeakIntoTheNextTap(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkLControl, fakeCtrlScan, 1000),
		down(vkRMenu, 0x38, 1000),
		up(vkRMenu, 0x38, 1100),
		up(vkLControl, fakeCtrlScan, 1100),
		down(vkRMenu, 0x38, 3000),
		up(vkRMenu, 0x38, 3100),
	), 2, 5)
}

func TestRealCtrlHeldBeforeIsNotATap(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkLControl, 0x1D, 1000),
		down(vkRMenu, 0x38, 1300), up(vkRMenu, 0x38, 1400),
		up(vkLControl, 0x1D, 1500),
	))
}

func TestRealCtrlPressedInsideThePressIsNotATap(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkRMenu, 0x38, 1000),
		down(vkLControl, 0x1D, 1100),
		up(vkRMenu, 0x38, 1200),
		up(vkLControl, 0x1D, 1250),
	))
}

func TestLongHoldIsNotATap(t *testing.T) {
	expectTaps(t, feedAll(down(vkRMenu, 0x38, 1000), up(vkRMenu, 0x38, 1000+MaxTapMs+1)))
}

func TestPressAtTheLimitIsStillATap(t *testing.T) {
	expectTaps(t, feedAll(down(vkRMenu, 0x38, 1000), up(vkRMenu, 0x38, 1000+MaxTapMs)), 1)
}

func TestAutorepeatDownsAreOneTap(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkRMenu, 0x38, 1000),
		down(vkRMenu, 0x38, 1040),
		down(vkRMenu, 0x38, 1070),
		up(vkRMenu, 0x38, 1100),
	), 3)
}

func TestAutorepeatDoesNotRestartTheClockOfALongHold(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkRMenu, 0x38, 1000),
		down(vkRMenu, 0x38, 1500),
		down(vkRMenu, 0x38, 1900),
		up(vkRMenu, 0x38, 1950),
	))
}

func TestATapStillWorksAfterALongHold(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkRMenu, 0x38, 1000), up(vkRMenu, 0x38, 3000),
		down(vkRMenu, 0x38, 4000), up(vkRMenu, 0x38, 4100),
	), 3)
}

func TestAKeyWhoseReleaseWasMissedStopsBlockingTaps(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkA, 0x1E, 1000),
		down(vkRMenu, 0x38, 1000+StaleKeyMs+1), up(vkRMenu, 0x38, 1000+StaleKeyMs+51),
	), 2)
}

func TestAHeldKeyThatKeepsRepeatingStillBlocks(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkA, 0x1E, 1000),
		down(vkA, 0x1E, 2000),
		down(vkA, 0x1E, 3000),
		down(vkRMenu, 0x38, 3500), up(vkRMenu, 0x38, 3550),
	))
}

func TestTheClockSurvivesTheTimestampWrappingAround(t *testing.T) {
	expectTaps(t, feedAll(
		down(vkRMenu, 0x38, 0xFFFFFF00), up(vkRMenu, 0x38, 0x00000050),
	), 1)
}

func TestHookMessagesAreMappedToDownAndUp(t *testing.T) {
	cases := []struct {
		message uintptr
		down    bool
		ok      bool
	}{
		{0x100, true, true},
		{0x104, true, true},
		{0x101, false, true},
		{0x105, false, true},
		{0x200, false, false},
	}
	for _, c := range cases {
		down, ok := isKeyDown(c.message)
		if down != c.down || ok != c.ok {
			t.Fatalf("message %#x: got (%v, %v), want (%v, %v)", c.message, down, ok, c.down, c.ok)
		}
	}
}
