import { Component } from "preact";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { t } from "./i18n/ru";
import { emitRefresh, emitRelaunch, nav, TAB_SCREENS } from "./nav";
import { exitApp } from "./platform/env";
import { onKey } from "./platform/keys";
import { screens } from "./screens";
import { Dialog } from "./ui/Dialog";
import { ErrorState } from "./ui/ErrorState";
import { ToastHost } from "./ui/Feedback";
import { useLifecycle, useNavVersion } from "./ui/hooks";
import { dialogLayer } from "./ui/overlay";
import { HintBar, TopBar } from "./ui/TopBar";
import { storage } from "./platform/storage";
import { applyIntent, parseLaunch } from "./platform/launch";

/** Crash guard: a screen that throws becomes the generic error state with «Повторить». */
class ErrorBoundary extends Component<{ children?: ComponentChildren }, { failed: boolean }> {
  state = { failed: false };
  componentDidCatch(e: unknown) {
    if (typeof console !== "undefined") console.error(e);
    this.setState({ failed: true });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <ErrorState
        code="internal"
        onRetry={() => {
          this.setState({ failed: false });
          nav.reset(storage.isSignedIn() || storage.getAnon() ? "home" : "login");
        }}
      />
    );
  }
}

/** First screen: signed in (or chose anonymous browsing) → Home, otherwise sign-in. */
export function startScreen(): "home" | "login" {
  return storage.isSignedIn() || storage.getAnon() ? "home" : "login";
}

export function App() {
  useNavVersion();
  const [exitOpen, setExitOpen] = useState(false);
  const cur = nav.current();
  const [layer, setLayer] = useState(dialogLayer.get());
  useEffect(() => {
    setLayer(dialogLayer.get());
    return dialogLayer.subscribe(() => setLayer(dialogLayer.get()));
  }, []);

  // app-shell key handling, lowest priority: Back and the colour keys
  useEffect(
    () =>
      onKey(
        (k) => {
          const c = nav.current();
          if (k.key === "back") {
            if (nav.canGoBack()) nav.back();
            else setExitOpen(true);
            return true;
          }
          if (!c || c.name === "login" || c.name === "player") return false;
          if (dialogLayer.get()) return false; // a modal dialog is up: nothing behind it reacts
          if (k.key === "red") nav.tab("search");
          else if (k.key === "green") nav.tab("catalog");
          else if (k.key === "yellow") emitRefresh();
          else if (k.key === "blue") nav.tab("settings");
          else return false;
          return true;
        },
        "after",
        true,
      ),
    [],
  );

  useLifecycle({
    onRelaunch: (p) => {
      setExitOpen(false);
      const intent = parseLaunch(p);
      if (intent) {
        // a deep link takes the screen: a dialog left open would trap the keys of what it opens
        const open = dialogLayer.get();
        if (open) {
          open.onClose();
          dialogLayer.set(null);
        }
        applyIntent(intent);
      } else emitRelaunch(p);
    },
  });

  if (!cur) return null;
  const Screen = screens[cur.name];
  const tab = TAB_SCREENS.indexOf(cur.name) >= 0;
  return (
    <div class="app">
      <ErrorBoundary key={cur.id}>
        <div class="screen" key={cur.id}>
          {tab ? <TopBar current={cur.name} /> : null}
          <div class={"screen-body" + (tab ? " with-topbar" : "")}>
            <Screen {...cur.props} />
          </div>
          {tab ? <HintBar /> : cur.name === "login" ? <HintBar onlyContext /> : null}
        </div>
      </ErrorBoundary>
      <ToastHost />
      {layer ? <Dialog {...layer} /> : null}
      {exitOpen ? (
        <Dialog
          title={t("exit.title")}
          initial="no"
          onClose={() => setExitOpen(false)}
          actions={[
            { id: "yes", label: t("common.yes"), onSelect: exitApp },
            { id: "no", label: t("common.no"), onSelect: () => setExitOpen(false) },
          ]}
        />
      ) : null}
    </div>
  );
}
