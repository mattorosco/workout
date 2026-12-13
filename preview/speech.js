// Spoken cues. A cue is { text, audioUrl?, pauseAfter? }.
// If audioUrl is set, that clip plays instead of speechSynthesis for that phrase,
// so recorded lines can replace any cue later without changing the player.

export const VOICE_KEY = "workout-voice";
export const SPEECH_RATE = 0.98;
export const SPEECH_PITCH = 1;
const PHRASE_PAUSE = 200;

const PREFERRED_NAMES = ["ava", "zoe", "evan", "nathan", "samantha"];

export function durationPhrase(seconds) {
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60;
    return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  }
  return `${seconds} seconds`;
}

export function voiceScore(voice) {
  const name = voice?.name || "";
  const lang = String(voice?.lang || "").toLowerCase().replace("_", "-");
  if (!lang.startsWith("en")) return 100;
  if (/premium/i.test(name)) return 0;
  if (/enhanced/i.test(name)) return 1;
  if (PREFERRED_NAMES.some((n) => new RegExp(`\\b${n}\\b`, "i").test(name))) return 2;
  if (lang === "en-us" || lang.startsWith("en-us")) return 3;
  return 4;
}

export function sortVoices(voices) {
  return (voices || [])
    .filter((voice) => String(voice.lang || "").toLowerCase().startsWith("en"))
    .slice()
    .sort((a, b) => {
      const score = voiceScore(a) - voiceScore(b);
      if (score) return score;
      const aUs = String(a.lang).toLowerCase().includes("us") ? 0 : 1;
      const bUs = String(b.lang).toLowerCase().includes("us") ? 0 : 1;
      if (aUs !== bUs) return aUs - bUs;
      const aNamed = PREFERRED_NAMES.findIndex((n) => new RegExp(`\\b${n}\\b`, "i").test(a.name));
      const bNamed = PREFERRED_NAMES.findIndex((n) => new RegExp(`\\b${n}\\b`, "i").test(b.name));
      if (aNamed !== bNamed) return (aNamed < 0 ? 99 : aNamed) - (bNamed < 0 ? 99 : bNamed);
      if (Boolean(a.localService) !== Boolean(b.localService)) return a.localService ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

export function chooseVoice(voices, savedName) {
  const ranked = sortVoices(voices);
  if (savedName) {
    const saved = ranked.find((voice) => voice.name === savedName);
    if (saved) return saved;
  }
  return ranked[0] || null;
}

export function watchVoices(onList) {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
  if (!synth) {
    onList([]);
    return () => {};
  }
  const emit = () => onList(synth.getVoices());
  emit();
  synth.addEventListener("voiceschanged", emit);
  return () => synth.removeEventListener("voiceschanged", emit);
}

function sentence(text) {
  const value = String(text || "").trim();
  if (!value) return "";
  return /[.!?]$/.test(value) ? value : `${value}.`;
}

export function introCues(title, bullets, audio) {
  if (audio?.intro) {
    const text = [sentence(title), ...(bullets || []).map(sentence)].filter(Boolean).join(" ");
    return [{ text, audioUrl: audio.intro, pauseAfter: PHRASE_PAUSE }];
  }
  const cues = [{ text: sentence(title), audioUrl: audio?.title || null, pauseAfter: PHRASE_PAUSE }];
  (bullets || []).forEach((bullet, index) => {
    cues.push({
      text: sentence(bullet),
      audioUrl: audio?.bullets?.[index] || null,
      pauseAfter: PHRASE_PAUSE,
    });
  });
  return cues;
}

export function workCues(spec, audio) {
  const bits = [];
  if (spec.sets > 1) bits.push(`Set ${spec.set} of ${spec.sets}`);
  if (spec.side) bits.push(`${spec.side} side`);
  if (spec.setLabel) bits.push(spec.setLabel);
  if (spec.dir) bits.push(spec.dir);
  bits.push(spec.timed ? durationPhrase(spec.seconds) : `${spec.reps} ${spec.unit || "reps"}`);
  if (audio?.work) {
    return [{ text: `${bits.join(", ")}, go`, audioUrl: audio.work, pauseAfter: 120 }];
  }
  return [
    ...bits.map((text) => ({ text: sentence(text), audioUrl: null, pauseAfter: 160 })),
    { text: "Go.", audioUrl: null, pauseAfter: 80 },
  ];
}

export function restCues(seconds, nextTitle) {
  const cues = [
    { text: "Rest.", audioUrl: null, pauseAfter: 160 },
    { text: sentence(durationPhrase(seconds)), audioUrl: null, pauseAfter: 180 },
  ];
  if (nextTitle) cues.push({ text: `Next, ${nextTitle}.`, audioUrl: null, pauseAfter: 160 });
  return cues;
}

export function lineCues(text, audioUrl) {
  const value = sentence(text);
  if (!value) return [];
  return [{ text: value, audioUrl: audioUrl || null, pauseAfter: 160 }];
}

export function createSpeaker() {
  let gen = 0;
  let voiceName = "";
  let clip = null;

  function currentVoice() {
    const synth = window.speechSynthesis;
    if (!synth) return null;
    return chooseVoice(synth.getVoices(), voiceName);
  }

  function stopClip() {
    if (!clip) return;
    clip.onended = null;
    clip.onerror = null;
    clip.pause();
    clip = null;
  }

  return {
    setVoiceName(name) {
      voiceName = name || "";
    },
    getVoiceName() {
      return voiceName;
    },
    stop() {
      gen += 1;
      stopClip();
      window.speechSynthesis?.cancel();
    },
    // Calls speechSynthesis.speak (or audio.play) before returning,
    // so the first phrase stays inside the user's tap.
    speak(cues, ondone) {
      this.stop();
      const my = gen;
      const list = (cues || []).filter((cue) => cue && (cue.text || cue.audioUrl));
      const finish = () => {
        if (my !== gen) return;
        ondone?.();
      };
      const run = (index) => {
        if (my !== gen) return;
        if (index >= list.length) {
          finish();
          return;
        }
        const cue = list[index];
        const next = () => {
          if (my !== gen) return;
          const pause = index === list.length - 1 ? 0 : (cue.pauseAfter ?? PHRASE_PAUSE);
          if (pause > 0) setTimeout(() => run(index + 1), pause);
          else run(index + 1);
        };
        if (cue.audioUrl) playClip(cue, next, () => speakText(cue, next, my));
        else speakText(cue, next, my);
      };

      function playClip(cue, next, fallback) {
        if (my !== gen) return;
        stopClip();
        const audio = new Audio(cue.audioUrl);
        clip = audio;
        let moved = false;
        const go = () => {
          if (moved || my !== gen) return;
          moved = true;
          next();
        };
        audio.onended = go;
        audio.onerror = () => fallback();
        const started = audio.play();
        if (started && typeof started.catch === "function") started.catch(() => fallback());
      }

      function speakText(cue, next, token) {
        const synth = window.speechSynthesis;
        const text = cue?.text || "";
        if (!synth || !text) {
          next();
          return;
        }
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = "en-US";
        utter.rate = SPEECH_RATE;
        utter.pitch = SPEECH_PITCH;
        const voice = currentVoice();
        if (voice) utter.voice = voice;
        let done = false;
        const go = () => {
          if (done || token !== gen) return;
          done = true;
          next();
        };
        utter.onend = () => {
          if (synth.speaking || synth.pending) return;
          go();
        };
        utter.onerror = go;
        synth.speak(utter);
        const words = text.split(/\s+/).length;
        const estimate = Math.min(9000, 500 + words * 420);
        const started = performance.now();
        let saw = false;
        const poll = () => {
          if (done || token !== gen) return;
          const elapsed = performance.now() - started;
          const speaking = synth.speaking || synth.pending;
          if (speaking) saw = true;
          if (saw && !speaking && elapsed > 240) {
            go();
            return;
          }
          if (elapsed > estimate + 1200) {
            go();
            return;
          }
          setTimeout(poll, 140);
        };
        setTimeout(poll, 180);
      }

      run(0);
    },
  };
}
