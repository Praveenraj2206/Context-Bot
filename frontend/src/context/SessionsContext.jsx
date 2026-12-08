import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import api, { errorMessage } from "../utils/api";

const SessionsContext = createContext(null);

export function SessionsProvider({ children }) {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [documents, setDocuments] = useState([]);

  const refresh = useCallback(async () => {
    try {
      const res = await api.get("/sessions");
      setSessions(res.data);
      setError("");
    } catch (err) {
      setError(errorMessage(err, "Couldn't load conversations"));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshDocuments = useCallback(async () => {
    try {
      const res = await api.get("/documents");
      setDocuments(res.data.documents);
    } catch {
      /* documents are optional for chat */
    }
  }, []);

  const updateSession = useCallback((id, patch) => {
    setSessions((list) => list.map((s) => (s._id === id ? { ...s, ...patch } : s)));
  }, []);

  useEffect(() => {
    refresh();
    refreshDocuments();
  }, [refresh, refreshDocuments]);

  return (
    <SessionsContext.Provider value={{ sessions, loading, error, refresh, updateSession, setSessions, documents, refreshDocuments }}>
      {children}
    </SessionsContext.Provider>
  );
}

export const useSessions = () => useContext(SessionsContext);
