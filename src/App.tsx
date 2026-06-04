import { DashboardProvider } from './state/DashboardContext';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './components/Dashboard';

/**
 * Composition root (ARCHITECTURE.md §9): provider + two-region layout
 * (sidebar + dashboard, UI-1). Holds no per-widget state itself.
 */
export function App() {
  return (
    <DashboardProvider>
      <div className="app">
        <Sidebar />
        <main className="main">
          <header className="main__header">
            <h1 className="main__title">Widget Dashboard</h1>
            <p className="main__subtitle">
              Reorderable widgets that survive a refresh.
            </p>
          </header>
          <Dashboard />
        </main>
      </div>
    </DashboardProvider>
  );
}
