import { useCallback, useEffect, useRef, useState } from "react";

const getRecognitionClass = () =>
  typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

const ERROR_MESSAGES = {
  "not-allowed": "Microphone access was blocked. Allow it in your browser's site settings.",
  "service-not-allowed": "Speech recognition is blocked by your browser settings.",
  "no-speech": "No speech detected. Try again and speak clearly.",
  "audio-capture": "No microphone was found on this device.",
  network: "Speech recognition needs an internet connection.",
  aborted: null,
};

/**
 * Free, in-browser speech-to-text using the Web Speech API (Chrome, Edge,
 * Safari). Text is handed to `onText` so the user can edit it before sending.
 */
export default function useSpeechRecognition({ onText, lang = "en-US" } = {}) {
  const Recognition = getRecognitionClass();
  const supported = Boolean(Recognition);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const recRef = useRef(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => () => recRef.current?.abort?.(), []);

  const stop = useCallback(() => {
    recRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    setError("");
    if (!supported) {
      setError("Voice input isn't supported in this browser. Try Chrome, Edge or Safari.");
      return;
    }
    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setError("Voice input needs a secure (https) connection.");
      return;
    }
    const rec = new Recognition();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interimText += res[0].transcript;
      }
      if (finalText) onTextRef.current?.(finalText.trim());
      setInterim(interimText);
    };
    rec.onerror = (event) => {
      const msg = ERROR_MESSAGES[event.error];
      if (msg !== null) setError(msg || "Voice input failed. Please try again.");
    };
    rec.onend = () => {
      setListening(false);
      setInterim("");
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch {
      setError("Couldn't start the microphone. Please try again.");
    }
  }, [Recognition, lang, supported]);

  const toggle = useCallback(() => (listening ? stop() : start()), [listening, start, stop]);

  return { supported, listening, interim, error, start, stop, toggle, clearError: () => setError("") };
}
