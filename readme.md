# Mini Synth

A polyphonic synthesizer that runs in your browser. Play it with a MIDI controller, your computer keyboard, or the on-screen keys.

![Mini Synth playing the Warm Pad preset](./images/mini-synth.png)

## Play it

**[Play Mini Synth in your browser](https://bstokes0971.github.io/mini-synth-gui/)** (Chrome or Edge for MIDI controllers).

To run it locally:

```bash
git clone https://github.com/bstokes0971/mini-synth-gui.git
cd mini-synth-gui
npm install
npm run dev
```

Then open http://localhost:5173 and press any key. Audio starts on your first key press or click.

To get one file you can open directly, share, or host anywhere:

```bash
npm run build      # writes dist/index.html (about 190 KB, no other files needed)
```

MIDI input needs Chrome or Edge. Everything else works in any current browser.

## What's inside

**Sound sources.** Two oscillators (saw, pulse, triangle, sine) with band-limited PolyBLEP waveforms, octave, semitone and fine tuning, pulse width, and hard sync. Plus a sub-oscillator one octave down and white noise.

**Unison.** Up to 7 stacked, detuned copies of each voice, spread across the stereo field.

**Filter.** A zero-delay-feedback 4-pole ladder (24 dB/oct) that self-oscillates at full resonance, and a 2-pole state-variable filter with low-pass, band-pass and high-pass modes. Both have input drive, key tracking, velocity and envelope amount.

**Envelopes.** Separate ADSR envelopes for the filter and the amplifier, with analog-style curves. Retriggering starts from the current level, so there are no clicks.

**LFO.** Sine, triangle, saw, square and sample-and-hold. It modulates pitch, filter, pulse width and amplitude, with an optional fade-in for delayed vibrato. The mod wheel adds vibrato and opens the filter.

**Voicing.** Poly (up to 16 voices, with quiet-voice stealing), mono, or legato with glide. Pitch bend range is adjustable, and there's per-note "analog" drift.

**Arpeggiator.** Up, down, up-down, random and as-played modes over 1 to 4 octaves. It has latch, gate length and tempo, and runs sample-accurately on the audio thread.

**Effects.** Drive, chorus, tempo-synced stereo or ping-pong delay, and reverb. A limiter on the output keeps it from clipping.

**Presets.** 18 factory presets covering pads, leads, basses, keys, plucks and arps. You can save your own (stored in the browser), or use **Copy link** to share a patch as a URL.

## Playing

| Input | What it does |
| --- | --- |
| `A W S E D F T G Y H U J K O L P ; '` | Notes, laid out like a piano: `A` is C and the top row is the black keys |
| `Z` / `X` | Computer keyboard octave down / up |
| `C` / `V` | Velocity down / up |
| `Space` (hold) | Sustain pedal |
| `Esc` | Stop all notes |
| On-screen keys | Click, drag across for glissando. Pressing nearer the front of a key plays louder |
| Knobs | Drag up/down, scroll, or use arrow keys. Hold `Shift` for fine control, double-click to reset |
| Right-click a knob | MIDI learn: then move a control on your controller to map it. Right-click again to remove |

MIDI input listens to all connected devices and channels: notes and velocity, pitch bend, mod wheel (CC 1), sustain pedal (CC 64), and all-notes-off (CC 120/123).

## How it's built

- `src/params.js` defines every parameter once (range, default, curve, display format). The engine and the UI both read it.
- `src/dsp/engine.js` is the whole synth engine in plain JavaScript, with no browser APIs, so it runs in an AudioWorklet, in a main-thread fallback for older browsers, and in Node for tests.
- `src/dsp/worklet.js` wraps the engine as an AudioWorklet, so audio runs on its own real-time thread.
- `src/main.js` and `src/ui/` hold the panel, keyboard, wheels, display and preset browser. There are no frameworks or runtime dependencies.

## Development

```bash
npm test           # engine tests: tuning, filters, envelopes, voicing, arp timing, stability
npm run bench      # CPU load under heavy patches
npm run render     # render every preset to renders/*.wav and print levels
```

The original Python/PyQt notebook version is kept in `legacy/`.

## License

MIT, see [LICENSE](LICENSE). Fonts are Barlow Semi Condensed and DotGothic16, under the SIL Open Font License (see `src/fonts/`).
