import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { App } from '../../src/app/App';
import { buildDemoUtterances, DEFAULT_DEMO_CONFIG } from '../../src/engines/demo/demoScript';
import { verifyPackage } from '../../src/engines/trust/verify';

describe('Simulated Demo Mode (Pass 4 §13–14 & §16)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds parser-compatible utterances omitting period on nonzero rates to demonstrate clarification', () => {
    const u = buildDemoUtterances(DEFAULT_DEMO_CONFIG);
    expect(u.isZeroInterest).toBe(false);
    expect(u.collectUtterance).toBe('17850 rupees, 1.75 percent, simple interest, 7 months');
    expect(u.periodClarifyUtterance).toBe('monthly');

    const zero = buildDemoUtterances({ ...DEFAULT_DEMO_CONFIG, ratePercent: '0' });
    expect(zero.isZeroInterest).toBe(true);
    expect(zero.collectUtterance).toContain('zero interest');
  });

  it('completes full simulated demo from Experience Vachan with ₹17,850, 1.75% monthly, 7 months, real signing, and verification', () => {
    render(<App />);
    fireEvent.click(screen.getByText('2. Experience Vachan'));

    // Setup form with default ₹17,850 / 1.75% / 7 months
    expect(screen.getByText(/Experience Vachan/i)).toBeDefined();
    fireEvent.click(screen.getByText('Start simulated demo →'));

    // Advance through all paced demo steps cleanly
    for (let i = 0; i < 20; i++) {
      act(() => {
        vi.advanceTimersByTime(400);
      });
    }

    // Reached SEALED screen with real signed demo package!
    expect(screen.getByText('Your agreement record is sealed')).toBeDefined();
    expect(screen.getByText(/₹20,036\.63/)).toBeDefined(); // Exact 17850 * (1 + 0.0175 * 7) = 20036.625 -> 20036.63

    // Verify this file -> shows Simulated / Demo mode provenance!
    fireEvent.click(screen.getByText('Verify this file'));
    expect(screen.getByText('Integrity verified. The record has not changed since it was signed.')).toBeDefined();
    expect(screen.getByText('Simulated / Demo record')).toBeDefined();
    expect(screen.getByText('Simulated (demo)')).toBeDefined();

    // Tamper demo works on demo package
    fireEvent.click(screen.getByText('Try tampering'));
    fireEvent.change(screen.getByLabelText(/Modified principal in copy/i), {
      target: { value: '20000' },
    });
    fireEvent.click(screen.getByText('Verify again'));
    expect(screen.getByText(/Tampering detected: E_HASH_MISMATCH/i)).toBeDefined();
  });

  it('supports zero-interest demo customization and exit cancels pending timers', () => {
    render(<App />);
    fireEvent.click(screen.getByText('2. Experience Vachan'));

    fireEvent.change(screen.getByLabelText(/Principal \(₹\)/i), { target: { value: '5000' } });
    fireEvent.change(screen.getByLabelText(/Interest rate \(%\)/i), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText(/Duration \(months\)/i), { target: { value: '6' } });
    fireEvent.click(screen.getByText('Start simulated demo →'));

    // Advance a couple steps, then Exit to Home
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.click(screen.getByText('Exit to Home'));
    expect(screen.getByText('Every promise deserves a record.')).toBeDefined();

    // Advancing timers further must not crash or leak into Home
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('Every promise deserves a record.')).toBeDefined();
  });

  it('supports ?demo=1 URL entry point without touching localStorage', () => {
    const setItemSpy = vi.fn();
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: vi.fn(() => null),
        setItem: setItemSpy,
        removeItem: vi.fn(),
      },
      configurable: true,
    });

    // Simulate ?demo=1
    const origLoc = window.location;
    Object.defineProperty(window, 'location', {
      value: { ...origLoc, search: '?demo=1', protocol: 'http:', hostname: 'localhost' },
      configurable: true,
    });

    render(<App />);
    expect(screen.getByText(/Experience Vachan/i)).toBeDefined();
    expect(setItemSpy).not.toHaveBeenCalled();

    Object.defineProperty(window, 'location', { value: origLoc, configurable: true });
  });
});

// Keep verifyPackage imported and verified for direct package checks
void verifyPackage;
