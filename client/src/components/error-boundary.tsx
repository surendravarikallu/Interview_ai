import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

interface Props {
  children: ReactNode;
  /** Changing this clears a caught error, e.g. the current route. */
  resetKey?: string;
}

/** Keeps a render error inside one page from blanking the whole app. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="max-w-md mx-auto py-24 px-6 text-center space-y-4">
        <h1 className="text-2xl font-bold text-foreground">This page could not be displayed</h1>
        <p className="text-sm text-muted-foreground">
          Your saved work is not affected. Reload the page to try again.
        </p>
        <Button className="rounded-xl font-bold" onClick={() => window.location.reload()}>
          Reload page
        </Button>
      </div>
    );
  }
}
