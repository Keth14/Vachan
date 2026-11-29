import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { App } from '../../src/app/App';

describe('Home Screen and UI Interaction (Task 3)', () => {
  it('renders the Vachan title and tagline in English by default', () => {
    render(<App />);

    expect(screen.getByText('Every promise deserves a record.')).toBeDefined();
    expect(screen.getByText('1. Make an agreement')).toBeDefined();
    expect(screen.getByText('2. Experience Vachan')).toBeDefined();
    expect(screen.getByText('3. Verify an agreement')).toBeDefined();
  });

  it('switches language to Hindi when Hindi toggle is clicked', () => {
    render(<App />);

    const hindiBtn = screen.getByRole('button', { name: 'हिन्दी' });
    fireEvent.click(hindiBtn);

    expect(screen.getByText('हर वादे का एक पक्का हिसाब होना चाहिए।')).toBeDefined();
    expect(screen.getByText('1. नया वचन बनाएँ')).toBeDefined();
    expect(screen.getByText('2. वचन का अनुभव करें')).toBeDefined();
    expect(screen.getByText('3. वचन सत्यापित करें')).toBeDefined();
  });

  it('navigates to Demo screen and back to home', () => {
    render(<App />);

    const demoBtn = screen.getByText('2. Experience Vachan');
    fireEvent.click(demoBtn);

    expect(screen.getByText('Experience Vachan (customize sample terms)')).toBeDefined();
    expect(screen.getByText('← Back to Home')).toBeDefined();

    const backBtn = screen.getByText('← Back to Home');
    fireEvent.click(backBtn);

    expect(screen.getByText('Every promise deserves a record.')).toBeDefined();
  });

  it('navigates to real Consent flow when Make an agreement is clicked', () => {
    render(<App />);
    fireEvent.click(screen.getByText('1. Make an agreement'));
    expect(screen.getByText('Before we begin')).toBeDefined();
    expect(screen.getByText('Borrower agrees to proceed')).toBeDefined();
    expect(screen.getByText('Lender agrees to proceed')).toBeDefined();
  });
});
