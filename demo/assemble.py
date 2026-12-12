"""Strip Gemini TTS's trailing static burst from each clip, then build narration.mp3 + timeline.json."""
import json, math, os, re, struct, subprocess, wave

HERE = os.path.dirname(os.path.abspath(__file__))
AUD = os.path.join(HERE, "audio")
SR, LEAD, GAP, TAIL = 24000, 0.6, 0.45, 1.5
QUIET_DB = -40

def db(seg):
    return 20 * math.log10(math.sqrt(sum(x * x for x in seg) / len(seg)) / 32768 + 1e-9)

def clean(name):
    w = wave.open(os.path.join(AUD, name + ".wav"))
    assert w.getframerate() == SR and w.getsampwidth() == 2 and w.getnchannels() == 1
    s = list(struct.unpack("<%dh" % w.getnframes(), w.readframes(w.getnframes())))
    win, end = SR // 100, len(s)
    while end > win and db(s[end - win:end]) > QUIET_DB and end > len(s) - SR:
        end -= win
    s = s[:end]
    while len(s) > win and db(s[-win:]) <= QUIET_DB:
        s = s[:-win]
    s += [0] * int(SR * 0.08)
    fi, fo = int(SR * 0.02), int(SR * 0.04)
    for i in range(min(fi, len(s))):
        s[i] = int(s[i] * i / fi)
    for i in range(min(fo, len(s))):
        s[-1 - i] = int(s[-1 - i] * i / fo)
    return s

scenes = json.load(open(os.path.join(HERE, "narration.json")))
mix, t, timeline = [0] * int(SR * LEAD), LEAD, []
for sc in scenes:
    clip = clean(sc["id"])
    dur = len(clip) / SR
    timeline.append({"id": sc["id"], "start": round(t, 3), "dur": round(dur, 3)})
    mix += clip + [0] * int(SR * GAP)
    t += dur + GAP
mix += [0] * int(SR * TAIL)
total = round(len(mix) / SR, 3)

wav = os.path.join(AUD, "mix.wav")
with wave.open(wav, "wb") as o:
    o.setnchannels(1); o.setsampwidth(2); o.setframerate(SR)
    o.writeframes(struct.pack("<%dh" % len(mix), *mix))
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", wav, "-af", "highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "44100", "-ac", "1", "-b:a", "128k", os.path.join(HERE, "narration.mp3")], check=True)

tl = {"total": total, "scenes": timeline}
json.dump(tl, open(os.path.join(HERE, "timeline.json"), "w"), indent=1)
html = os.path.join(HERE, "index.html")
page = open(html).read()
page, n = re.subn(r"const TL = \{.*?\};", "const TL = " + json.dumps(tl, separators=(",", ":")) + ";", page, count=1)
assert n == 1
open(html, "w").write(page)
print(f"total={total}s")
for x in timeline:
    print(f"{x['id']:9} {x['start']:6.2f}s {x['dur']:5.2f}s")
