import React from 'react';
import ReactDOM from 'react-dom/client';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AppProvider } from './context/AppContext';
import { swUpdateController } from './utils/swUpdateController';
import AppContent from './App';
import './index.css';

swUpdateController.start();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary scope="app">
      <AppProvider>
        <AppContent />
      </AppProvider>
    </AppErrorBoundary>
  </React.StrictMode>
);
