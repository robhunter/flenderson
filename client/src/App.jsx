import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Dashboard from './pages/Dashboard.jsx';
import AgentDetail from './pages/AgentDetail.jsx';
import './app.css';

export default function App() {
  return (
    <BrowserRouter>
      <div className="app">
        <header className="app-header">
          <a href="/" className="app-title">Flenderson</a>
          <span className="app-subtitle">The HR department for your AI agents</span>
        </header>
        <main className="app-main">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/agents/:name" element={<AgentDetail />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
