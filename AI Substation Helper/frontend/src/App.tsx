import React, { useState, useEffect } from "react";
import axios from "axios";

type Role = "user" | "assistant";

interface AttachmentMeta {
  attachmentId: string;
  filePath: string;
  originalName: string;
  mimeType: string;
}

interface RetrievedChunk {
  id: string;
  document_id: string;
  chunk_index: number;
  text: string;
  score: number;
}

interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  attachments?: AttachmentMeta[];
  retrieved?: RetrievedChunk[]; // optional: RAG snippets attached to assistant messages
}

interface ConversationSummary {
  id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
  last_message: string | null;
}

const API_BASE_URL = "http://localhost:5000";

function App() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentMeta[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);

  // Load conversation list
  const loadConversations = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/conversations`);
      const data = res.data as { conversations: ConversationSummary[] };
      setConversations(data.conversations || []);
    } catch (err) {
      console.error("Error loading conversations:", err);
    }
  };

  // Load a specific conversation
  const loadConversationById = async (id: string) => {
    try {
      setError(null);
      setLoading(true);
      const res = await axios.get(`${API_BASE_URL}/api/conversations/${id}`);
      const data = res.data as {
        conversationId: string;
        messages: ChatMessage[];
        title: string | null;
      };
      setConversationId(data.conversationId);
      setMessages(data.messages || []);
      setPendingAttachments([]);
      setInput("");
    } catch (err) {
      console.error("Error loading conversation:", err);
      setError("Failed to load conversation.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConversations();
  }, []);

  const sendMessage = async () => {
    if (!input.trim() && pendingAttachments.length === 0) return;
    setError(null);
    setLoading(true);

    try {
      const res = await axios.post(`${API_BASE_URL}/api/chat`, {
        conversationId,
        message: input.trim() || "(Image sent)",
        attachmentMetas: pendingAttachments,
      });

      // backend returns { conversationId, messages: [...], retrieved: [...] }
      const data = res.data as {
        conversationId: string;
        messages: ChatMessage[];
        retrieved?: RetrievedChunk[];
      };

      setConversationId(data.conversationId);

      // Attach retrieved chunks from API to the assistant message object
      const msgs = (data.messages || []).map((m) => ({ ...m })); // shallow copy

      if (data.retrieved && data.retrieved.length > 0) {
        // find the assistant message (the one with role === 'assistant')
        const assistantMsg = msgs.find((m) => m.role === "assistant");
        if (assistantMsg) {
          assistantMsg.retrieved = data.retrieved;
        }
      }

      setMessages((prev) => [...prev, ...msgs]);
      setInput("");
      setPendingAttachments([]);
      // refresh conversation list to update last message / new conversation
      loadConversations();
    } catch (err) {
      console.error(err);
      setError("Failed to contact the server.");
    } finally {
      setLoading(false);
    }
  };

  const uploadFile = async (file: File) => {
    setError(null);

    const form = new FormData();
    form.append("file", file);

    try {
      const res = await axios.post(`${API_BASE_URL}/api/upload`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      setPendingAttachments((prev) => [...prev, res.data as AttachmentMeta]);
    } catch (err) {
      console.error("Upload error:", err);
      setError("Image upload failed.");
    }
  };

  const startNewChat = () => {
    setConversationId(null);
    setMessages([]);
    setPendingAttachments([]);
    setInput("");
    setError(null);
  };

  // Helper: short snippet trimming for UI
  function snippet(text: string, maxChars = 200) {
    if (!text) return "";
    return text.length <= maxChars ? text : text.slice(0, maxChars) + " ...";
  }

  return (
    <div className="flex justify-center items-center min-h-screen bg-slate-950 text-slate-100">
      <div className="w-full max-w-5xl h-[85vh] flex rounded-2xl bg-slate-900 border border-slate-700 shadow-xl overflow-hidden">
        {/* Sidebar */}
        <aside className="hidden sm:flex w-64 flex-col border-r border-slate-800 bg-slate-950/40">
          <div className="p-3 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-400">
              Conversations
            </span>
            <button
              onClick={startNewChat}
              className="text-xs px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700"
            >
              New
            </button>
          </div>

          <div className="flex-1 overflow-y-auto text-xs">
            {conversations.length === 0 && (
              <p className="p-3 text-slate-500">No conversations yet.</p>
            )}

            {conversations.map((c) => {
              const isActive = c.id === conversationId;
              const title = c.title || "Untitled conversation";
              const preview = c.last_message || "";

              return (
                <button
                  key={c.id}
                  onClick={() => loadConversationById(c.id)}
                  className={`w-full text-left px-3 py-2 border-b border-slate-800/60 hover:bg-slate-800/60 ${
                    isActive ? "bg-slate-800" : ""
                  }`}
                >
                  <div className="font-medium truncate">{title}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {preview}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main chat area */}
        <div className="flex-1 flex flex-col">
          {/* Header */}
          <header className="p-4 border-b border-slate-700 flex items-center justify-between">
            <div>
              <h1 className="text-lg font-semibold">⚡ Substation Assistant</h1>
              <p className="text-xs text-slate-400">
                Ask questions or upload images of equipment.
              </p>
            </div>
            {conversationId && (
              <span className="text-[10px] text-slate-500">
                Conv: {conversationId.slice(0, 8)}…
              </span>
            )}
          </header>

          {/* Message area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && (
              <p className="text-center text-sm text-slate-500">
                Start chatting...
              </p>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${
                  msg.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[80%] px-4 py-2 rounded-xl text-sm whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "bg-blue-600 text-white rounded-br-none"
                      : "bg-slate-800 text-slate-200 rounded-bl-none"
                  }`}
                >
                  <div>{msg.content}</div>

                  {/* attachments preview */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {msg.attachments.map((att) => (
                        <div
                          key={att.attachmentId}
                          className="relative w-24 h-24 rounded-lg overflow-hidden border border-slate-700 bg-slate-900"
                        >
                          <img
                            src={`${API_BASE_URL}${att.filePath}`}
                            alt={att.originalName}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* RAG Sources — only for assistant messages */}
                  {msg.role === "assistant" && msg.retrieved && msg.retrieved.length > 0 && (
                    <div className="mt-2 text-xs text-slate-400">
                      <div className="font-medium">Sources</div>
                      {msg.retrieved.map((r) => (
                        <div key={r.id} className="mt-1">
                          <div className="truncate">{snippet(r.text, 200)}</div>
                          <div className="text-[10px] text-slate-500">
                            Source: {r.document_id} · chunk {r.chunk_index} · score {r.score.toFixed(3)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Pending attachments preview */}
          {pendingAttachments.length > 0 && (
            <div className="px-4 pt-2 space-y-1">
              <p className="text-xs text-slate-400 mb-1">Attached:</p>
              <div className="flex flex-wrap gap-2">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.attachmentId}
                    className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-700 bg-slate-900"
                  >
                    <img
                      src={`${API_BASE_URL}${att.filePath}`}
                      alt={att.originalName}
                      className="w-full h-full object-cover"
                    />
                    <button
                      className="absolute top-0 right-0 px-1 text-[10px] bg-black/60 text-slate-100"
                      onClick={() =>
                        setPendingAttachments((prev) =>
                          prev.filter((a) => a.attachmentId !== att.attachmentId)
                        )
                      }
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="px-4 pt-1 text-xs text-red-400">{error}</div>
          )}

          {/* Input area */}
          <footer className="p-4 border-t border-slate-700 flex gap-2">
            <input
              type="file"
              accept="image/*"
              onChange={(e) => e.target.files && uploadFile(e.target.files[0])}
              className="hidden"
              id="upload-btn"
            />

            <label
              htmlFor="upload-btn"
              className="cursor-pointer text-lg px-3 py-2 bg-slate-800 rounded-lg hover:bg-slate-700"
            >
              📎
            </label>

            <textarea
              placeholder="Type your message..."
              className="flex-1 resize-none p-2 rounded-lg bg-slate-800 outline-none border border-slate-700 text-sm"
              value={input}
              disabled={loading}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
            />

            <button
              onClick={sendMessage}
              disabled={loading}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg text-white disabled:opacity-50"
            >
              {loading ? "..." : "Send"}
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}

export default App;
