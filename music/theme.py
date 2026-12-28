# The music of OpenAnt: "Under the Grass", for an old saloon piano and a small squeeze box.
# Every note is written here and every sound is made here. python theme.py <out.wav>
import sys, numpy as np
from multiprocessing import Pool
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, fftconvolve
SR = 44100
NAMES = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
def midi(n):
    v = NAMES[n[0]]; i = 1
    while n[i] in '#b': v += 1 if n[i] == '#' else -1; i += 1
    return v + 12*(int(n[i:]) + 1)
hz = lambda m: 440*2**((m - 69)/12)

# ---- the piano: three strings a little out of tune, struck by a hard old hammer
HARD = (0, 0.25, 0.5, 0.75, 1.0)
def strings(m):
    R = np.random.default_rng(500 + m); f = hz(m); d = float(np.clip(3.4 - (m - 45)*0.045, 0.9, 3.4)); t = np.arange(int(d*SR))/SR; B = 0.00035*2**((m - 60)/9)
    out = np.zeros((len(HARD), len(t)))
    for c, a in ((-7.5, 0.8), (0.8, 1), (8.5, 0.75)):
        q = f*2**((c + R.uniform(-1.5, 1.5))/1200)
        for k in range(1, 26):
            h = k*q*np.sqrt(1 + B*k*k)
            if h > 6500: break
            fall = 1.1 + (m - 45)*0.045 + h/1500
            wave = np.sin(2*np.pi*h*t + R.uniform(0, 6.28))*(0.72*np.exp(-t*fall*1.9) + 0.28*np.exp(-t*fall*0.55))
            for i, hard in enumerate(HARD): out[i] += wave*a*abs(np.sin(np.pi*k*0.118))/0.36/k**(2.0 - 0.4*hard)*(1 + 0.4*np.exp(-((h - 1500)/600)**2))
    k = int(0.05*SR); knock = sosfilt(butter(2, [280, 3200], 'band', fs=SR, output='sos'), R.normal(0, 1, k))*np.exp(-np.arange(k)/SR*110); a = int(0.0012*SR)
    for i, hard in enumerate(HARD): out[i, :k] += knock*(0.5 + 0.8*hard); out[i, :a] *= np.linspace(0, 1, a)
    return m, (out/3.2).astype(np.float32)
def ends(s, a, r):
    k = min(int(a*SR), len(s)); s[:k] *= np.linspace(0, 1, k); k = min(int(r*SR), len(s)); s[-k:] *= np.linspace(1, 0, k); return s
def reeds(m, d, a=0.012, r=0.03):            # the squeeze box
    t = np.arange(int(max(d, 0.09)*SR))/SR; f = hz(m); s = 0
    for q in (0.9985, 1.002):
        for k in range(1, 15):
            h = f*k*q
            if h < 6000: s = s + np.sin(2*np.pi*h*t + k*k)*k**-0.75*(1 + 1.3*np.exp(-((h - 900)/420)**2))
    return ends(s*0.16*(1 + 0.05*np.sin(2*np.pi*6*t)), a, r)

CH = {'Am': 'A C E', 'C': 'C E G', 'F': 'F A C', 'G': 'G B D', 'D': 'D F# A', 'Dm': 'D F A', 'Em': 'E G B', 'Gm': 'G Bb D', 'Bb': 'Bb D F', 'Bbm': 'Bb Db F', 'E7': 'E G# D', 'B7': 'B D# A', 'G7': 'G B F',
      'C7': 'C E Bb', 'F7': 'F A Eb', 'A7': 'A C# G', 'D7': 'D F# C', 'Dm6': 'D F B', 'F#o': 'F# A C', 'Bo': 'B D F'}
def tones(c, low):
    out = []
    for n in CH[c].split():
        m = midi(n + '1')
        while m < low: m += 12
        out.append(m)
    return sorted(out)
def root(c, low=41):
    m = midi(CH[c].split()[0] + '1')
    while m < low: m += 12
    return m

# ---- time: each bar has its own speed and its own swing
START, BEATS, SWINGS = [0.15], [], []
def pace(*bpm, swing=0.6):
    for q in bpm: BEATS.append(60/q); SWINGS.append(swing); START.append(START[-1] + 240/q)
def when(bar, e):
    if e >= 8: return when(bar + 1, e - 8) if bar + 1 < len(BEATS) else START[-1]
    b, h = divmod(e, 2); return START[bar] + (b + (SWINGS[bar] if h else 0))*BEATS[bar]

# ---- everything played is first written down, then sounded
notes, box = [], []; rr = np.random.default_rng(8)
def strike(t, m, d, vel): notes.append((max(0, t), m, d, vel*rr.uniform(0.9, 1.06)))
# n.l a note of l eighths, n+n.l together, ,n.l with a crushed note before it, ~n+n.l trembling, ^n.l harder, *n.l short, _n.l rings on
def right(bar, text, vel=0.72, shift=0, octave=False):
    for k, line in enumerate(text.strip().split('|')):
        at = 0
        for w in line.split():
            n, l = w.split('.'); l = int(l); marks = ''
            while n[0] in ',~^*_': marks += n[0]; n = n[1:]
            if n != 'r':
                a, z = when(bar + k, at), when(bar + k, at + l); v = vel*(1.1 if at % 4 == 0 else 0.93)*(1.2 if '^' in marks else 1); ms = [midi(q) + shift for q in n.split('+')]
                if '~' in marks:
                    c = max(6, int(round((z - a)/0.068)))
                    for i in range(c): strike(a + (z - a)*i/c, ms[i % len(ms)], 0.11, v*(0.62 + 0.3*np.sin(np.pi*i/c)))
                else:
                    if octave and len(ms) == 1: ms = [ms[0] - 12] + ms
                    if ',' in marks: strike(a - 0.055, ms[-1] - 1, 0.05, v*0.7)
                    for j, m in enumerate(ms): strike(a + 0.008*j, m, (z - a)*(0.35 if '*' in marks else 0.93) + (1.3 if '_' in marks else 0), v)
            at += l
        assert at == 8, (bar + k, at, line)
def sing(bar, text, vol=0.15, shift=0):      # the squeeze box has the tune
    for k, line in enumerate(text.strip().split('|')):
        at = 0
        for w in line.split():
            n, l = w.split('.'); l = int(l); short = '*' in n; n = n.strip(',~^*_')
            if n != 'r':
                a, z = when(bar + k, at), when(bar + k, at + l)
                for m in [midi(q) + shift for q in n.split('+')][-1:]: box.append((a, m, (z - a)*(0.45 if short else 0.94), vol*(1.08 if at % 4 == 0 else 0.95), -0.2, 0.02, 0.05))
            at += l
        assert at == 8, (bar + k, at, line)
def hold(bar, chords, vol=0.05, low=55):     # long soft chords of the squeeze box
    for b, q in enumerate(chords.split()):
        q = q.split('/')
        for i, c in enumerate(q):
            a, z = when(bar + b, 4*i), when(bar + b, 4*i + 8//len(q))
            for j, m in enumerate(tones(c, low)): box.append((a, m, (z - a)*0.98, vol, -0.4 + 0.3*j, 0.35, 0.3))
# the left hand: o low note, O in octaves, x chord, u the fifth, w a step towards the next chord, 3 5 6 7 a walk, p t rings on
def left(bar, chords, ways, vel=0.5, squeeze=0.1):
    cs = [c.split('/') for c in chords.split()]; ways = ways.split()
    for b, q in enumerate(cs):
        BEAT = BEATS[bar + b]
        for e, w in enumerate(ways[b % len(ways)]):
            c = q[-1] if e >= 4 else q[0]; r = root(c); t = when(bar + b, e)
            if w in 'oO': strike(t, r, BEAT*0.6, vel*1.08)
            if w == 'O': strike(t + 0.006, r - 12, BEAT*0.6, vel*0.6)
            if w == 'u': strike(t, r + (6 if c.endswith('o') else 7) - (12 if r > 46 else 0), BEAT*0.6, vel)
            if w == 'w': strike(t, root(cs[(b + 1) % len(cs)][0]) + (2 if e == 6 else 1), BEAT*0.45, vel*0.95)
            if w in '3567': strike(t, r + {'3': tones(c, r)[1] - r, '5': 7, '6': 9, '7': 10}[w], BEAT*0.55, vel)
            if w == 'p': strike(t, r, BEAT*3.6, vel)
            if w == 't': strike(t, tones(c, r + 5)[(e//2) % 3], BEAT*2.4, vel*0.8)
            if w == 'x':
                for j, m in enumerate(tones(c, 55)): strike(t + 0.005*j, m, BEAT*0.28, vel*0.72)
                if squeeze:
                    for j, m in enumerate(tones(c, 57)): box.append((t, m, BEAT*0.42, squeeze, -0.4 + 0.15*j, 0.012, 0.03))

b = 0; MARKS = []
def part(name, bars, *bpm, swing=0.6):
    global b; b = len(BEATS); MARKS.append((START[-1], name)); pace(*(bpm if len(bpm) == bars else [bpm[0]]*bars), swing=swing); return b

TIPTOE = '''E5.1 *A5.1 G#5.1 A5.1 C6.2 *B5.1 *A5.1 | G#5.1 B5.1 *E5.1 D5.2 E5.1 ,F5.1 D5.1 | *C5.1 E5.1 A5.1 B5.1 ,C6.2 E6.1 C6.1 | D6.1 B5.1 F5.1 D6.1 ^G#5+E6.2 D6.1 B5.1 |
    C6.1 *A5.1 *A5.1 E5.1 A5.1 C6.1 ,E6.2 | F6.1 E6.1 C6.1 A5.1 F5+A5.2 G5.1 A5.1 | D#6.1 C6.1 A5.1 F#5.1 E5.1 G#5.1 B5.1 D6.1 | C5+E5+A5.2 *E5.1 *G5.1 B5.1 A5.1 G5.1 F5.1'''
TIPTOE_CHORDS = 'Am E7 Am Dm6/E7 Am F F#o/E7 Am/G7'
SUN = '''G5.1 E5+C6.2 G5.1 E5+C6.1 D6.1 ,E6.2 | F5+D6.1 B5.2 G5.1 A5.1 B5.1 D6.1 F6.1 | E6.1 C6+G6.2 E6.1 D6.1 C6.1 ,G5.2 | G#5+E6.2 D6.1 C6.1 B5.1 G#5.1 E5.1 G#5.1 |
    A5+F6.1 C6.1 A5+F6.2 E6.1 D6.1 C6.1 A5.1 | D#6.1 E6.1 D#6.1 C6.1 G5+E6.2 C6.1 G5.1 | F#5.1 A5.1 ,C6.1 D6.2 F#6.1 E6.1 D6.1 | ~G5+F6.4 ^G#5+E6.1 B5.1 G#5.1 E5.1'''

part('early morning, slow', 6, 70, 70, 74, 76, 92, 108, swing=0.54)
hold(b, 'Am F Dm E7', 0.055); left(b, 'Am F Dm E7', 'p..t..t.', 0.42); left(b + 4, 'Am/F E7', 'o.x.o.x. o.x.x...', 0.42, 0.07)
right(b, '''r.2 _E5.2 _A5.3 _B5.1 | _C6.3 _A5.1 _F5.4 | r.1 _D5.1 _F5.2 _E5.1 _D5.1 _A5.2 | _G#5.2 _B4.2 _E5.2 _D5.2 | *C5.1 *E5.1 *A5.1 *E5.1 *C5.1 *F5.1 *A5.1 *C6.1 | B5.1 *G#5.1 B5.1 D6.1 ~E5+G#5.4''', 0.58)

part('on tiptoe', 8, 116)
left(b, TIPTOE_CHORDS, 'o.x.u.x. o.x.u.xw o.x.u.x. o.x.o.xw o.xxu.x. o.x.u.ww o.x.o.x. o.x.o.xw'); right(b, TIPTOE)

part('out in the sun', 8, 116)
left(b, 'C G7 C E7 F F#o/C D7 G7/E7', 'O.x.u.x. o.x.u.xx O.x.u.xw o.x.u.xw O.x.u.x. o.x.o.x. o.xxu.x. o.x.o.xw', 0.54); right(b, SUN, 0.78)

part('under the boards', 8, 116)
right(b, '''A2+A3.1 C4.1 B3.1 C4.1 *E4.1 *D#4.1 E4.2 | F4.1 E4.1 D4.1 C4.1 *B3.1 *G#3.1 B3.2 | *A3.1 C4.1 B3.1 A3.1 G3.1 A3.1 ,C4.2 | F#3.1 A3.1 C4.1 D#4.1 E4.1 D4.1 C4.1 B3.1 |
  D4.1 F4.1 E4.1 D4.1 *A4.1 *G#4.1 A4.2 | C4.1 E4.1 D#4.1 E4.1 A4.1 E4.1 C4.2 | B3.1 D#4.1 F#4.1 A4.1 B4.1 A4.1 F#4.1 D#4.1 | E4.1 G#4.1 B4.1 D5.1 E5.1 G#5.1 B5.1 D6.1''', 0.64)
right(b, '''r.1 *C6+E6.1 r.2 *C6+E6.1 r.2 *A5.1 | r.2 *B5+D6.1 r.2 *G#5+D6.1 *B5.1 r.1 | r.1 *C6+E6.1 r.1 *E6.1 r.2 *G6.1 *E6.1 | r.2 *A5+D#6.1 r.2 *G#5+D6.1 r.2 |
  r.1 *D6+F6.1 r.2 *D6+F6.1 r.1 *A5.1 *D6.1 | r.2 *C6+E6.1 r.1 *C6+E6.1 r.1 *A6.1 *E6.1 | r.1 *D#6.1 r.2 *A5+D#6.1 r.2 *F#6.1 | r.8''', 0.5)

part('tiptoe with runs', 8, 116)
left(b, 'Am/E7 Am Dm Am/F#o F E7 Am C7', 'O.x.o.xw O.x.u.xx O.x.u.xw o.x.o.xw O.x.u.ww o.xxo.x. o.x.O... o.x.u.xw', 0.55)
right(b, '''E6.1 C6+A6.1 G#6.1 A6.1 E6.1 D6.1 B5.1 G#5.1 | A5.1 B5.1 C6.1 D6.1 ,E6.2 C6.1 A5.1 | A5+F6.2 E6.1 F6.1 D6.1 A5.1 ,F5.2 | E5.1 A5.1 C6.1 E6.1 D#6.1 C6.1 A5.1 F#5.1 |
  ~A5+F6.3 E6.1 C6.1 A5.1 G5.1 F5.1 | E5.1 G#5.1 B5.1 D6.1 F6.1 E6.1 B5.1 G#5.1 | A5.1 *C6.1 *B5.1 *G#5.1 ^A4+C5+E5+A5.4 | Bb4.1 C5.1 E5.1 G5.1 Bb5.1 G5.1 E5.1 C5.1''', 0.78)

part('a lazy stroll', 16, 106)
left(b, 'F F Bb F Dm G7 C7 C7 F F7 Bb Bbm F D7 Gm/C7 F/A7', 'o.x.u.x. o.x.u.x. o.x.u.xw o.x.u.x. o.x.u.x. o.x.u.xw o.x.u.x. o.x.u.xw', 0.46, 0.05)
sing(b, '''A4.3 C5.1 F5.4 | E5.1 F5.1 E5.1 C5.1 A4.4 | Bb4.3 D5.1 F5.2 G5.2 | A5.5 r.3 | A5.2 F5.2 D5.3 F5.1 | G5.2 D5.1 F5.1 B4.4 | C5.1 D5.1 E5.1 G5.1 Bb5.2 A5.1 G5.1 | E5.4 r.4''')
right(b, '''r.6 *A5.1 *C6.1 | r.4 *F6.1 *E6.1 *C6.1 *A5.1 | r.4 *D6.1 *F6.1 *D6.1 *Bb5.1 | r.3 C6.1 F6.1 E6.1 ,C6.1 A5.1 | r.4 *A5.1 *D6.1 *F6.1 *D6.1 | r.4 *G5.1 *B5.1 *D6.1 *F6.1 | r.8 | r.2 C5.1 E5.1 G5.1 Bb5.1 C6.1 E6.1''', 0.52)
right(b + 8, '''F5+A5.3 C6.1 ,A5.2 F5.2 | Eb5.1 F5.1 A5.1 C6.1 Eb6.2 C6.2 | D6.1 C6.1 Bb5.1 A5.1 Bb5.1 D6.1 F6.2 | Db6.2 Bb5.1 F5.1 ~Db5+F5.4 |
  C5+F5.1 A5.1 C6.1 F6.1 E6.1 F6.1 C6.2 | F#5.1 A5.1 C6.1 D6.1 ,Eb6.2 D6.1 C6.1 | Bb5.2 D6.1 G5.1 Bb5.1 A5.1 G5.1 E5.1 | A5+F6.2 C6.1 A5.1 G5.1 E5.1 C#5.1 A4.1''', 0.7)

part('dust and long shadows', 16, 104, swing=0.52)
left(b, 'Dm Dm A7 A7 A7 A7 Dm Dm Gm Gm Dm Dm E7 A7 Dm Dm/G7', 'O..xo.x. o..xo.xx', 0.52, 0.06)
hold(b + 8, 'Gm Gm Dm Dm E7 A7 Dm', 0.045)
right(b, '''D5.3 F5.1 A5.2 G5.2 | F5.1 E5.1 F5.1 G5.1 ,A5.4 | C#5.3 E5.1 G5.2 F5.2 | E5.1 F5.1 E5.1 C#5.1 A4.4 | E5.3 G5.1 Bb5.2 A5.2 | G5.1 F5.1 G5.1 Bb5.1 ~A5+C#6.4 | D6.2 A5.1 F5.1 A5.2 D5.2 | F5.1 E5.1 D5.2 *A5.1 *Bb5.1 *B5.1 *C6.1 |
  Bb5+D6.3 C6.1 Bb5.2 G5.2 | A5.1 Bb5.1 A5.1 G5.1 D5.4 | F5+A5.3 G5.1 F5.2 D5.2 | E5.1 F5.1 G#5.1 A5.1 ,D6.4 | E6.2 D6.1 B5.1 G#5.2 B5.2 | A5.1 C#6.1 E6.1 G6.1 F6.1 E6.1 C#6.1 A5.1 | D6.1 A5.1 F5.1 A5.1 D5.2 F5.2 | ~D5+F5.4 G5.1 A5.1 B5.1 D6.1''', 0.72)

part('a walk with a swagger', 12, 120, swing=0.63)
left(b, 'G7 C7 G7 G7 C7 C7 G7 E7 Am D7 G7 D7/B7', 'ox3x5x6x 7x6x5x3x ox3x5x6x ox5x3x5w', 0.5, 0.06)
right(b, ''',B5+D6.2 *D6.1 B5.1 G5.1 A5.1 ,B5.2 | E5.1 G5.1 Bb5.1 C6.1 Bb5.1 G5.1 E5.2 | G5.1 B5.1 D6.1 F6.1 ,E6.2 D6.1 B5.1 | D6.1 ,B5.1 G5.1 F5.1 D5.1 F5.1 G5.2 |
  ~G5+Bb5.3 C6.1 Eb6.1 E6.1 C6.1 Bb5.1 | G5.1 E5.1 G5.1 Bb5.1 C6.2 ,E6.2 | D6.1 F6.1 D6.1 B5.1 G5.1 ,B5.1 D6.2 | G#5.1 B5.1 D6.1 E6.1 D6.1 B5.1 G#5.1 E5.1 |
  A5.1 C6.1 E6.1 A6.1 G6.1 E6.1 C6.1 A5.1 | F#5.1 A5.1 C6.1 Eb6.1 D6.1 C6.1 A5.1 F#5.1 | G5+B5.2 D6.1 ,B5.1 G5.1 E5.1 D5.2 | F#5.1 A5.1 F#5.1 D5.1 ^D#5+A5+B5.4''', 0.76)

part('noon, nobody moves', 8, 88, 84, 84, 84, 84, 84, 84, 96, swing=0.52)
hold(b, 'Em C G D Em C Am B7', 0.06); left(b, 'Em C G D Em C Am B7', 'p.t.t.t.', 0.4)
right(b, '''_B5.2 _G5.2 _E5.1 _F#5.1 _G5.2 | _E5.2 _G5.2 _C6.4 | _B5.3 _A5.1 _G5.2 _D5.2 | _F#5.2 _A5.2 _D6.4 | _E6.2 _B5.2 _G5.1 _A5.1 _B5.2 | _C6.2 _G5.2 _E6.2 _D6.2 | _C6.1 _B5.1 _A5.2 _E5.4 | F#5.1 A5.1 B5.1 D#6.1 F#6.1 D#6.1 B5.1 A5.1''', 0.56)

part('run', 16, 126)
left(b, 'Em Em Am B7 Em C F#o B7 Am Am Em Em C Am B7 Em/E7', 'oxuxoxux Oxuxoxux', 0.48, 0.07)
right(b, '''E5.1 F#5.1 G5.1 A5.1 B5.1 A5.1 G5.1 F#5.1 | E5.1 G5.1 B5.1 E6.1 D6.1 B5.1 G5.1 E5.1 | A5.1 B5.1 C6.1 D6.1 E6.1 D6.1 C6.1 A5.1 | B5.1 D#6.1 F#6.1 D#6.1 B5.2 *B5.1 *B5.1 |
  *G5+B5.1 *G5+B5.1 r.1 *G5+B5.1 E6.2 B5.2 | *G5+C6.1 *G5+C6.1 r.1 *G5+C6.1 E6.2 G6.2 | F#6.1 E6.1 C6.1 A5.1 F#5.1 A5.1 C6.1 E6.1 | D#6.1 B5.1 A5.1 F#5.1 D#5.1 F#5.1 A5.1 B5.1 |
  ~C6+E6.4 D6.1 C6.1 B5.1 A5.1 | E6.1 C6.1 A5.1 C6.1 E5.2 A5.2 | ~B5+E6.4 D6.1 B5.1 G5.1 E5.1 | G5.1 F#5.1 G5.1 B5.1 E5.2 *G5.1 *B5.1 |
  C6.1 B5.1 C6.1 E6.1 G6.1 E6.1 C6.1 G5.1 | A5.1 G#5.1 A5.1 C6.1 E6.1 C6.1 A5.1 E5.1 | F#5.1 A5.1 B5.1 D#6.1 F#6.1 A6.1 F#6.1 D#6.1 | ^E5+B5+E6.2 *B5.1 *G5.1 ^G#5+D6+E6.4''', 0.76)

part('tiptoe, the squeeze box leads', 8, 112)
left(b, TIPTOE_CHORDS, 'o.x.u.x. o.x.u.xw o.x.u.x. o.x.o.xw', 0.46, 0); sing(b, TIPTOE, 0.16, -12)
right(b, '''r.2 *E6.1 r.1 *A6.1 *G#6.1 *A6.1 r.1 | r.1 *D6.1 *B5.1 r.1 *G#5.1 *B5.1 *D6.1 *E6.1 | r.2 *E6.1 *C6.1 r.2 *A6.1 *E6.1 | r.2 *F6.1 *D6.1 r.1 *B5.1 *D6.1 *G#6.1 |
  A6.1 *E6.1 *C6.1 r.2 *E6.1 *A6.1 *E6.1 | r.2 *F6.1 *A6.1 *F6.1 *C6.1 r.2 | *A6.1 *F#6.1 *D#6.1 *C6.1 *B5.1 *D6.1 *E6.1 *G#6.1 | A6.2 *E6.1 *C6.1 r.1 Bb5.1 G5.1 E5.1''', 0.5)

part('the sun again, lower down', 8, 114)
left(b, 'F C7 F A7 Bb Bo/F G7 C7/A7', 'O.x.u.x. o.xxu.x. O.x.u.xw o.x.u.xx', 0.54); right(b, SUN, 0.76, -7)
right(b, '''r.8 | r.8 | r.6 *C6.1 *F6.1 | r.4 *E6.1 *C#6.1 *A5.1 *C#6.1 | r.4 *F6.1 *D6.1 *Bb5.1 *F6.1 | r.8 | r.4 *D6.1 *F6.1 *G6.1 *F6.1 | ~E6+Bb6.4 *A6.1 *E6.1 *C#6.1 *A5.1''', 0.46)

part('showing off', 8, 118)
left(b, 'Dm Am E7 Am Dm Am F#o/E7 Am', 'O..x..x. O..x..x. O..x..x. O.x.o.xw', 0.56)
right(b, '''F5.1 A5.1 D6.1 F6.1 ,E6.1 D6.1 A5.1 F5.1 | E5.1 A5.1 C6.1 E6.1 C6.1 B5.1 A5.2 | G#5.1 A5.1 B5.1 D6.1 ,F6.2 E6.1 D6.1 | C6.1 E6.1 A6.1 E6.1 C6.1 A5.1 ,E5.2 |
  D6.1 *A5.1 F6.1 *A5.1 E6.1 *A5.1 D6.1 *A5.1 | C6.1 *E5.1 E6.1 *E5.1 D6.1 *E5.1 C6.1 *E5.1 | D#6.1 C6.1 A5.1 F#5.1 G#5.1 B5.1 D6.1 F6.1 | E6.1 C6.1 A5.1 *A5.1 *E5.1 *C5.1 A4.2''', 0.78)

part('all together', 8, 116)
left(b, TIPTOE_CHORDS, 'O.x.u.xx O.x.u.xw', 0.56, 0.11); right(b, TIPTOE, 0.7, 0, True)

part('and home', 4, 108, 98, 84, 66)
left(b, 'Am/F Dm/E7 Am', 'o.x.o.x. o.x.o.x. o.x.p...', 0.46, 0.07); hold(b + 3, 'Am', 0.05)
right(b, 'A5.1 E5.1 C5.1 A4.1 F5.1 C5.1 A4.1 F4.1 | D5.1 A4.1 F4.1 A4.1 ~G#4+E5.4 | *A4.1 *C5.1 *B4.1 *G#4.1 _A4+C5+E5.4 | _A3+E4+A4.8', 0.6)

if __name__ == '__main__':
    N = int((START[-1] + 3)*SR); dry = np.zeros((N, 2)); wet = np.zeros(N); rnd = np.random.default_rng(11)
    def put(t, s, vol, pan, room):
        i = int((t + rnd.uniform(0, 0.006))*SR); s = s[:max(0, N - i)]*vol; n = len(s)
        dry[i:i + n, 0] += s*np.cos((pan + 1)*np.pi/4); dry[i:i + n, 1] += s*np.sin((pan + 1)*np.pi/4); wet[i:i + n] += s*room
    with Pool(3) as pool: piano = dict(pool.imap_unordered(strings, sorted({n[1] for n in notes})))
    for t, m, d, vel in notes:               # the damper falls when the key is let go
        s = piano[m][round(min(1, vel)*4)]; n = min(len(s), int((d + 0.09)*SR)); s = s[:n].astype(float); k = min(n, int(0.085*SR)); s[-k:] *= np.linspace(1, 0, k)**1.7
        put(t, s*vel**1.15, 0.34, float(np.clip((m - 66)/40, -0.45, 0.45)), 0.16)
    for t, m, d, vol, pan, a, r in box: put(t, reeds(m, d, a, r), vol, pan, 0.2)
    r = np.random.default_rng(3); t = np.arange(int(1.1*SR))/SR; air = r.normal(0, 1, (len(t), 2))*np.exp(-t*5.5)[:, None]; air = sosfilt(butter(1, [300, 4500], 'band', fs=SR, output='sos'), air, axis=0); air /= np.sqrt((air**2).sum(0))
    out = dry + 0.55*np.stack([fftconvolve(wet, air[:, i])[:N] for i in (0, 1)], 1); out = out[:int((START[-1] + 1.2)*SR)]; k = int(1.2*SR); out[-k:] *= np.linspace(1, 0, k)[:, None]
    out *= 0.115/np.sqrt((out**2).mean()); out = np.tanh(out*1.1)/1.1; wavfile.write(sys.argv[1], SR, (np.clip(out, -1, 1)*32767).astype(np.int16))
    for t, name in MARKS: print('%d:%02d  %s' % (t//60, t % 60, name))
    print('%d bars, %.0f s, %d notes, peak %.2f' % (len(BEATS), len(out)/SR, len(notes) + len(box), abs(out).max()))
