import React from 'react';

interface Props {
  children: React.ReactNode;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
}

/**
 * Top-level recovery ErrorBoundary (Pass 5 Part A3).
 * Offers a safe restart without fabricating success, deleting downloaded records,
 * or claiming nothing was signed unless established.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  private handleRestart = () => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="vachan-flow-container" role="alert">
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">वचन · Vachan</div>
          <h1 className="vachan-step-title">Something interrupted the display</h1>
          <p className="vachan-body-text">
            The screen encountered an unexpected display error. Any file you already downloaded
            remains saved on your device.
          </p>
          <p className="vachan-subtext">
            स्क्रीन में अप्रत्याशित त्रुटि आई है। यदि आपने पहले कोई फ़ाइल डाउनलोड की है, तो वह आपके डिवाइस पर सुरक्षित है।
          </p>
          <div className="vachan-step-actions">
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={this.handleRestart}
            >
              Return to Home / होम पर लौटें
            </button>
          </div>
        </section>
      </main>
    );
  }
}
