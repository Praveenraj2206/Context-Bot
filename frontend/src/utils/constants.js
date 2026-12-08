export const CONTEXTS = [
  {
    id: "generic", name: "Generic", emoji: "💬", accent: "#22c55e",
    desc: "All-purpose assistant for everyday questions and ideas.",
    headline: "What's on your mind?",
    sub: "Ask me anything — ideas, questions, drafts, decisions. I'm here for all of it.",
    starters: ["Help me plan a productive week", "Explain quantum computing simply", "Draft a polite follow-up email"],
  },
  {
    id: "love", name: "Love", emoji: "❤️", accent: "#ff5c93",
    desc: "Navigate relationships, feelings, and hard conversations.",
    headline: "Let's talk about what matters most.",
    sub: "Relationships, feelings, hard conversations. A safe space to think things through.",
    starters: ["How do I start a difficult conversation?", "Ideas for a thoughtful anniversary", "How to rebuild trust"],
  },
  {
    id: "mentor", name: "Mentor", emoji: "🧠", accent: "#facc15",
    desc: "Goal-setting, career growth, and personal development.",
    headline: "Ready to level up?",
    sub: "Share your goals, challenges, or something you're learning. Let's figure it out together.",
    starters: ["Build me a 30-day learning plan", "How do I ask for a promotion?", "Beat procrastination"],
  },
  {
    id: "coding", name: "Coding", emoji: "💻", accent: "#60a5fa",
    desc: "Debug code, plan architecture, and ship faster.",
    headline: "Ship something great today.",
    sub: "Paste your code, describe a bug, or plan an architecture. Let's build.",
    starters: ["Explain Python decorators", "Design a REST API for a todo app", "Why is my React state stale?"],
  },
  {
    id: "math", name: "Math", emoji: "📐", accent: "#fbbf24",
    desc: "Proofs, problems, and concepts explained clearly.",
    headline: "Numbers don't lie. Let's prove it.",
    sub: "Problems, proofs, or concepts — walk me through what you're working on.",
    starters: ["Solve x² − 5x + 6 = 0", "What is a derivative, intuitively?", "Prove √2 is irrational"],
  },
  {
    id: "robotics", name: "Robotics", emoji: "🤖", accent: "#22d3ee",
    desc: "Sensors, actuators, algorithms, and embedded systems.",
    headline: "Let's engineer something real.",
    sub: "Sensors, actuators, algorithms, or circuits — bring your robotics challenge here.",
    starters: ["Line-follower robot with Arduino", "PID control explained", "Choose a motor driver"],
  },
  {
    id: "environment", name: "Environment", emoji: "🌱", accent: "#34d399",
    desc: "Sustainability, ecology, and climate action.",
    headline: "Small actions, big impact.",
    sub: "Sustainability, ecology, climate — ask your questions or explore what you can do.",
    starters: ["Reduce my carbon footprint", "How do solar panels work?", "Composting at home"],
  },
];

export const CONTEXT_MAP = Object.fromEntries(CONTEXTS.map((c) => [c.id, c]));
export const getContext = (id) => CONTEXT_MAP[id] || CONTEXT_MAP.generic;

export const FORMATS = [
  { id: "normal", label: "Normal", hint: "Natural response" },
  { id: "bullets", label: "Bullets", hint: "Concise bullet points" },
  { id: "paragraph", label: "Paragraph", hint: "Flowing prose" },
  { id: "table", label: "Table", hint: "Structured table" },
  { id: "steps", label: "Step-by-step", hint: "Numbered steps" },
];

export const BACKGROUNDS = {
  generic: "/backgrounds/generic.svg",
  love: "/backgrounds/love.svg",
  environment: "/backgrounds/environment.svg",
  robotics: "/backgrounds/robotics.svg",
  coding: "/backgrounds/coding.svg",
  math: "/backgrounds/math.svg",
  mentor: "/backgrounds/mentor.svg",
};

export function formatDate(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function formatBytes(n) {
  if (!n && n !== 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
