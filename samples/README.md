# Samples

Three Spanish (`es-01`..`es-03`) and three English (`en-01`..`en-03`) dictation-style sentences for `bin/bench`. Each `.txt` is the reference text of the `.wav` with the same name.

The `.wav` files are synthetic: generated with the macOS `say` voices Paulina (Spanish) and Samantha (English), converted to 16 kHz mono. They are clean and unlike a real voice, so the word error rates are optimistic. Replace them with your own voice:

```sh
bin/bench --record --name es-01                  # stop with Enter
bin/bench --record --name en-01 --seconds 12
```

`--record` overwrites the `.wav`, keeps the `.txt` and benches the new recording. Read the sentence from the `.txt` aloud. The `es-`, `en-` and `ca-` name prefix sets the language; add a matching `.txt` next to a new recording to get a WER. Details: [tools/bench/README.md](../tools/bench/README.md).
