import React from 'react';
import ReactDOM from 'react-dom/client';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AppProvider } from './context/AppContext';
import AppContent from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary scope="app">
      <AppProvider>
        <AppContent />
      </AppProvider>
    </AppErrorBoundary>
  </React.StrictMode>
);
