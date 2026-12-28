import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { NexusLogo } from '../components/brand/NexusLogo';
import { EmptyState } from '../components/ui/EmptyState';
import { ClassFilterPicker } from '../components/ui/ClassFilterPicker';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { AuthProvider } from '../context/AuthContext';
import { LoginPage } from '../pages/LoginPage';

describe('NEXUS VISION AI Frontend Unit Tests', () => {
  it('renders custom SVG NexusLogo with wordmark', () => {
    render(<NexusLogo size={36} />);
    expect(screen.getByRole('img', { name: /NEXUS VISION AI logo/i })).toBeInTheDocument();
    expect(screen.getByText('NEXUS')).toBeInTheDocument();
    expect(screen.getByText('VISION AI')).toBeInTheDocument();
  });

  it('renders EmptyState message and action button', () => {
    const onAction = vi.fn();
    render(
      <MemoryRouter>
        <EmptyState
          icon={<span>Icon</span>}
          title="No data yet"
          description="Run detection first."
          actionLabel="Start Now"
          onAction={onAction}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('No data yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start Now' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('toggles Core 4 preset in ClassFilterPicker', () => {
    const onChange = vi.fn();
    render(
      <ClassFilterPicker
        availableClasses={['person', 'dog', 'cat', 'car', 'bus']}
        selected={[]}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Core 4/i }));
    expect(onChange).toHaveBeenCalledWith(['person', 'dog', 'cat', 'car']);
  });

  it('validates empty LoginPage submission', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ detail: 'Unauthorized' }) }),
    );
    render(
      <MemoryRouter>
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <LoginPage />
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/enter both your email/i);
  });
});
