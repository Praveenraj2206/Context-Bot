import React, { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Composer from "../components/Composer";
import MessageBubble from "../components/MessageBubble";
import { ToastProvider } from "../components/ui";

const wrap = (ui) => render(<MemoryRouter><ToastProvider>{ui}</ToastProvider></MemoryRouter>);

function ComposerHarness({ onSend = () => {}, documents = [] }) {
  const [value, setValue] = useState("");
  const [format, setFormat] = useState("normal");
  const [docs, setDocs] = useState([]);
  return (
    <>
      <Composer value={value} onChange={setValue} onSend={() => onSend({ value, format, docs })} format={format} onFormatChange={setFormat} documents={documents} selectedDocs={docs} onSelectedDocsChange={setDocs} placeholder="Message" />
      <output data-testid="state">{JSON.stringify({ value, format, docs })}</output>
    </>
  );
}

describe("Composer", () => {
  it("sends on Enter, keeps Shift+Enter for new lines", async () => {
    const onSend = vi.fn();
    wrap(<ComposerHarness onSend={onSend} />);
    const box = screen.getByLabelText("Message");
    await userEvent.type(box, "hello{Shift>}{Enter}{/Shift}there");
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.type(box, "{Enter}");
    expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ value: "hello\nthere" }));
  });

  it("disables send for empty input", () => {
    wrap(<ComposerHarness />);
    expect(screen.getByLabelText("Send message")).toBeDisabled();
  });

  it("selects a response format", async () => {
    wrap(<ComposerHarness />);
    await userEvent.click(screen.getByLabelText(/Response format/));
    await userEvent.click(screen.getByRole("option", { name: /Table/ }));
    expect(screen.getByTestId("state").textContent).toContain('"format":"table"');
  });

  it("selects documents for RAG", async () => {
    wrap(<ComposerHarness documents={[{ _id: "d1", filename: "manual.pdf" }]} />);
    await userEvent.click(screen.getByLabelText("Ask your documents"));
    await userEvent.click(screen.getByText("manual.pdf"));
    expect(screen.getByTestId("state").textContent).toContain('"docs":["d1"]');
    expect(screen.getByLabelText("Remove manual.pdf")).toBeInTheDocument();
  });

  it("shows a clear error when speech recognition is unsupported", async () => {
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    wrap(<ComposerHarness />);
    await userEvent.click(screen.getByLabelText("Start voice input"));
    expect(screen.getByText(/isn't supported in this browser/)).toBeInTheDocument();
  });

  it("puts recognised speech into the editable input", async () => {
    let instance;
    class FakeRecognition {
      constructor() { instance = this; }
      start() {}
      stop() { this.onend?.(); }
      abort() {}
    }
    window.webkitSpeechRecognition = FakeRecognition;
    wrap(<ComposerHarness />);
    await userEvent.click(screen.getByLabelText("Start voice input"));
    expect(screen.getByText(/Listening/)).toBeInTheDocument();
    act(() => {
      instance.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: "what is rag" }], { isFinal: true })] });
    });
    expect(screen.getByLabelText("Message")).toHaveValue("what is rag");
    await userEvent.type(screen.getByLabelText("Message"), " exactly");
    expect(screen.getByLabelText("Message")).toHaveValue("what is rag exactly");
    act(() => instance.onerror({ error: "not-allowed" }));
    expect(screen.getByText(/Microphone access was blocked/)).toBeInTheDocument();
    delete window.webkitSpeechRecognition;
  });
});

describe("MessageBubble", () => {
  it("renders markdown tables and citations with sources", async () => {
    wrap(
      <MessageBubble
        message={{
          role: "assistant",
          context: "coding",
          content: "| Term | Value |\n| --- | --- |\n| Warranty | 24 months [1] |",
          sources: [{ index: 1, filename: "manual.pdf", page: 2, snippet: "warranty lasts 24 months" }],
        }}
      />
    );
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("manual.pdf")).toBeInTheDocument();
    expect(screen.getByText("p. 2")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Source 1"));
    expect(document.getElementById("src-1")).toHaveAttribute("open");
  });

  it("shows typing indicator while streaming with no text yet", () => {
    wrap(<MessageBubble message={{ role: "assistant", context: "math", content: "" }} streaming />);
    expect(screen.getByLabelText("Assistant is typing")).toBeInTheDocument();
  });

  it("hides voice for guests and shows it for users", () => {
    const { unmount } = wrap(<MessageBubble message={{ role: "assistant", content: "hi" }} allowVoice={false} />);
    expect(screen.queryByLabelText("Play voice")).toBeNull();
    unmount();
    wrap(<MessageBubble message={{ role: "assistant", content: "hi" }} />);
    expect(screen.getByLabelText("Play voice")).toBeInTheDocument();
  });
});
