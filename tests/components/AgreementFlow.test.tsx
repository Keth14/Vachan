import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from '../../src/app/App';
import fixtures from '../fixtures/crypto-fixtures.json';

describe('Pass 3 UI Integration & End-to-End Acceptance Scenarios (A–G)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const startAndConsent = (lender = 'Test Lender', borrower = 'Test Borrower') => {
    render(<App />);
    fireEvent.click(screen.getByText('1. Make an agreement'));
    fireEvent.click(screen.getByText('Borrower agrees to proceed'));
    fireEvent.click(screen.getByText('Lender agrees to proceed'));
    fireEvent.click(screen.getByText('Type instead & continue →'));

    fireEvent.change(screen.getByLabelText(/Lender name/i), { target: { value: lender } });
    fireEvent.change(screen.getByLabelText(/Borrower name/i), { target: { value: borrower } });
    fireEvent.click(screen.getByText('Continue →'));
  };

  it('Scenario A: Complete Normal Interest flow, seal, download, verify, and tamper demo', () => {
    // Mock URL.createObjectURL & revokeObjectURL for download test
    const createUrlSpy = vi.fn(() => 'blob:mock-url');
    const revokeUrlSpy = vi.fn();
    globalThis.URL.createObjectURL = createUrlSpy;
    globalThis.URL.revokeObjectURL = revokeUrlSpy;

    startAndConsent('Test Lender', 'Test Borrower');

    fireEvent.change(screen.getByLabelText('Loan details'), {
      target: { value: '10000 rupees at 2 percent per month simple interest for 12 months' },
    });
    fireEvent.click(screen.getByText('Check terms →'));

    // Disbursement
    expect(screen.getByText(/Has Test Borrower received the money in full/i)).toBeDefined();
    fireEvent.click(screen.getByText('Received in full'));

    // Review
    expect(screen.getByText('Review all terms together')).toBeDefined();
    expect(screen.getByText('₹12,400')).toBeDefined();
    expect(screen.getByText('Comparison, not agreed')).toBeDefined();

    fireEvent.click(screen.getByText('Proceed to confirmations →'));

    // Borrower handoff
    expect(screen.getByText('Pass the phone to Test Borrower.')).toBeDefined();
    fireEvent.click(screen.getByText('I am Test Borrower'));

    // Comprehension
    fireEvent.change(screen.getByLabelText(/Total amount to return/i), {
      target: { value: '12400' },
    });
    fireEvent.click(screen.getByText('Check answer →'));

    // Borrower confirmation
    expect(screen.getByText(/Test Borrower, do you agree/i)).toBeDefined();
    fireEvent.click(screen.getByText('Agree'));

    // Lender handoff
    expect(screen.getByText('Pass the phone to Test Lender.')).toBeDefined();
    fireEvent.click(screen.getByText('I am Test Lender'));

    // Lender confirmation -> Seal
    fireEvent.click(screen.getByText('Agree'));
    fireEvent.click(screen.getByText('Seal & sign agreement →'));

    // Sealed screen
    expect(screen.getByText('Your agreement record is sealed')).toBeDefined();
    expect(screen.getByText('Answered correctly.')).toBeDefined();

    // Download
    const dlBtn = screen.getByText(/Download signed record/i);
    fireEvent.click(dlBtn);
    expect(createUrlSpy).toHaveBeenCalledTimes(1);

    // Tamper demo on Sealed screen
    fireEvent.click(screen.getByText('Try tampering'));
    fireEvent.change(screen.getByLabelText(/Modified principal in copy/i), {
      target: { value: '15000' },
    });
    fireEvent.click(screen.getByText('Verify again'));
    expect(screen.getByText(/Tampering detected: E_HASH_MISMATCH/i)).toBeDefined();

    // Verify this file shortcut
    fireEvent.click(screen.getByText('Verify this file'));
    expect(
      screen.getByText('Integrity verified. The record has not changed since it was signed.')
    ).toBeDefined();
  });

  it('Scenario B: Missing rate period triggers explicit period question without guessing monthly', () => {
    startAndConsent();
    fireEvent.change(screen.getByLabelText('Loan details'), {
      target: { value: '10000 rupees, do rupaye saikda, simple interest, 12 months' },
    });
    fireEvent.click(screen.getByText('Check terms →'));

    // Must ask rate period explicitly
    expect(screen.getByText('Is the interest charged every month or every year?')).toBeDefined();
  });

  it('Scenario C: Zero interest skips period/method and states repayment starts on receipt', () => {
    startAndConsent('Test Lender', 'Test Borrower');
    fireEvent.change(screen.getByLabelText('Loan details'), {
      target: { value: '5000 rupees zero interest for 6 months' },
    });
    fireEvent.click(screen.getByText('Check terms →'));

    // Straight to Disbursement (skipped period & method)
    fireEvent.click(screen.getByText('Not yet received'));
    expect(screen.getAllByText('₹5,000').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/the period has not started/i)).toBeDefined();
  });

  it('Scenario E: Rejection at lender confirmation never seals a record', () => {
    startAndConsent('Test Lender', 'Test Borrower');
    fireEvent.change(screen.getByLabelText('Loan details'), {
      target: { value: '5000 rupees zero interest 6 months' },
    });
    fireEvent.click(screen.getByText('Check terms →'));
    fireEvent.click(screen.getByText('Received in full'));
    fireEvent.click(screen.getByText('Proceed to confirmations →'));
    fireEvent.click(screen.getByText('I am Test Borrower'));
    fireEvent.click(screen.getByText('Skip check'));
    fireEvent.click(screen.getByText('Agree'));
    fireEvent.click(screen.getByText('I am Test Lender'));
    fireEvent.click(screen.getByText('Do not agree'));

    expect(screen.getByText('Test Lender did not agree to these terms.')).toBeDefined();
    expect(screen.getByText('No record was sealed. You can return to Review to change a term, or cancel and discard this draft.')).toBeDefined();
  });

  it('Scenario F: Unsafe parser inputs and unclear consent never invent terms or confirm', () => {
    startAndConsent();
    const textarea = screen.getByLabelText('Loan details');

    for (const unsafe of ['not 10000 rupees', '2 percent or 3 percent', '30 days']) {
      fireEvent.change(textarea, { target: { value: unsafe } });
      fireEvent.click(screen.getByText('Check terms →'));
      expect(screen.getByRole('alert')).toBeDefined();
      expect(screen.getByText('What loan terms did you both agree on?')).toBeDefined();
    }

    // Complete valid terms and test "haan lekin" at borrower confirmation
    fireEvent.change(textarea, { target: { value: '5000 rupees zero interest 6 months' } });
    fireEvent.click(screen.getByText('Check terms →'));
    fireEvent.click(screen.getByText('Received in full'));
    fireEvent.click(screen.getByText('Proceed to confirmations →'));
    fireEvent.click(screen.getByText('I am Test Borrower'));
    fireEvent.click(screen.getByText('Skip check'));

    fireEvent.change(screen.getByLabelText(/Type your response/i), {
      target: { value: 'haan lekin' },
    });
    fireEvent.click(screen.getByText('Submit typed response'));
    expect(screen.getByText(/Your response was unclear/i)).toBeDefined();
    expect(screen.getByText(/Test Borrower, do you agree/i)).toBeDefined();
  });

  it('Scenario G: Independent file import verifies golden package and rejects malformed/oversized files', async () => {
    render(<App />);
    fireEvent.click(screen.getByText('3. Verify an agreement'));

    const fileInput = screen.getByLabelText('Choose Vachan JSON file') as HTMLInputElement;

    // 1. Valid golden package
    const goldenBytes = new TextEncoder().encode(JSON.stringify(fixtures.goldenPackage));
    const goldenFile = {
      name: 'golden.json',
      size: goldenBytes.length,
      arrayBuffer: async () => goldenBytes.buffer,
    } as unknown as File;

    fireEvent.change(fileInput, { target: { files: [goldenFile] } });
    await waitFor(() => {
      expect(
        screen.getByText('Integrity verified. The record has not changed since it was signed.')
      ).toBeDefined();
    });
    expect(screen.getByText('1FC2 · FA36 · 7761')).toBeDefined();
    expect(screen.getByText('B18B · 86CE · 1389')).toBeDefined();

    // 2. Oversized file rejected BEFORE reading arrayBuffer
    const arrayBufferSpy = vi.fn();
    const hugeFile = {
      name: 'huge.json',
      size: 250000,
      arrayBuffer: arrayBufferSpy,
    } as unknown as File;

    fireEvent.change(fileInput, { target: { files: [hugeFile] } });
    await waitFor(() => {
      expect(screen.getByText('E_TOO_LARGE')).toBeDefined();
    });
    expect(arrayBufferSpy).not.toHaveBeenCalled();

    // 3. Malformed JSON file
    const badBytes = new TextEncoder().encode('{not-json');
    const badFile = {
      name: 'bad.json',
      size: badBytes.length,
      arrayBuffer: async () => badBytes.buffer,
    } as unknown as File;

    fireEvent.change(fileInput, { target: { files: [badFile] } });
    await waitFor(() => {
      expect(screen.getByText('E_FORMAT')).toBeDefined();
    });
  });

  it('renders script-tag party names as harmless plain text without executing', () => {
    startAndConsent('<script>alert(1)</script>', 'Test Borrower');
    expect(screen.getByText('What loan terms did you both agree on?')).toBeDefined();
    fireEvent.click(screen.getByText('Enter step by step instead'));
    fireEvent.change(screen.getByLabelText(/Exact amount in ₹/i), { target: { value: '5000' } });
    fireEvent.click(screen.getByText('Set exact value →'));
    fireEvent.change(screen.getByLabelText(/Exact rate/i), { target: { value: '0' } });
    fireEvent.click(screen.getByText('Set exact value →'));
    fireEvent.change(screen.getByLabelText(/Exact duration/i), { target: { value: '6' } });
    fireEvent.click(screen.getByText('Set exact value →'));
    fireEvent.click(screen.getByText('Received in full'));

    expect(screen.getByText('<script>alert(1)</script>')).toBeDefined();
  });
});
