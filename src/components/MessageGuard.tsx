import React from "react";

/**
 * One message that can't be drawn says so, and the rest of Chat stays. Without
 * this, a single odd table, card or picture took the whole app to "Something
 * went wrong", and the conversation with it, on every open.
 */
export default class MessageGuard extends React.Component<{ text: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error) { console.error("A message could not be drawn:", e); }
  // More of a reply arrived, or it was changed: try again.
  componentDidUpdate(before: { text: string }) { if (this.state.failed && before.text !== this.props.text) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="max-w-[85%] rounded-2xl bg-surface-container-high p-5 text-sm text-foreground">
        <p className="mb-2 text-on-surface-variant">This message couldn't be shown the usual way. Here are its words.</p>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{this.props.text}</p>
      </div>
    );
  }
}
