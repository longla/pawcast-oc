"""Generate one narration clip per scene with Gemini TTS, then a timing manifest."""
import base64, json, os, subprocess, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "audio")
MODEL = os.environ.get("TTS_MODEL", "gemini-3.8-flash-tts")
VOICE = os.environ.get("TTS_VOICE", "Sulafat")
KEY = os.environ["NANOBANANA_GEMINI_API_KEY"]
GAP = 0.45

def synth(scene):
    body = {
        "contents": [{"parts": [{"text": scene["text"]}]}],
        "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": VOICE}}}},
    }
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
        data=json.dumps(body).encode(), headers={"content-type": "application/json", "x-goog-api-key": KEY})

    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                data = json.load(r)
            break
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 7:
                raise
            time.sleep(8 * (attempt + 1))
    part = data["candidates"][0]["content"]["parts"][0]["inlineData"]
    pcm = os.path.join(OUT, f"{scene['id']}.pcm")
    wav = os.path.join(OUT, f"{scene['id']}.wav")
    open(pcm, "wb").write(base64.b64decode(part["data"]))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", pcm, wav], check=True)
    os.remove(pcm)
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", wav], capture_output=True, text=True).stdout)
    return scene["id"], dur

os.makedirs(OUT, exist_ok=True)
scenes = json.load(open(os.path.join(HERE, "narration.json")))
with ThreadPoolExecutor(2) as ex:
    durs = dict(ex.map(synth, scenes))

t, timeline, lst = 0.6, [], os.path.join(OUT, "list.txt")
silence = os.path.join(OUT, "gap.wav")
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"anullsrc=r=24000:cl=mono", "-t", str(GAP), silence], check=True)
lead = os.path.join(OUT, "lead.wav")
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"anullsrc=r=24000:cl=mono", "-t", "0.6", lead], check=True)
lines = [f"file '{lead}'"]
for s in scenes:
    timeline.append({"id": s["id"], "start": round(t, 3), "dur": round(durs[s["id"]], 3), "text": s["text"]})
    t += durs[s["id"]] + GAP
    lines += [f"file '{os.path.join(OUT, s['id'] + '.wav')}'", f"file '{silence}'"]
open(lst, "w").write("\n".join(lines) + "\n")
mp3 = os.path.join(HERE, "narration.mp3")
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-ar", "44100", "-ac", "1", "-b:a", "96k", mp3], check=True)
json.dump({"total": round(t + 1.5, 3), "scenes": timeline}, open(os.path.join(HERE, "timeline.json"), "w"), indent=1)
print(f"voice={VOICE} model={MODEL} total={t:.1f}s")
for x in timeline:
    print(f"{x['id']:9} {x['start']:6.1f}s  {x['dur']:5.1f}s")
