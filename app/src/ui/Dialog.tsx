import type { ComponentChildren } from "preact";
import { FocusScope, FocusZone } from "../focus";
import { Button } from "./Button";
import { useBack } from "./hooks";

export interface DialogAction {
  id: string;
  label: string;
  primary?: boolean;
  onSelect: () => void;
}

export interface DialogProps {
  title: string;
  text?: ComponentChildren;
  actions: DialogAction[];
  /** Back / click outside; usually closes without a choice */
  onClose: () => void;
  /** action that gets the initial focus (default: the first) */
  initial?: string;
  /** the actions one under another, full width (three or more, or long labels) */
  stack?: boolean;
}

/** Modal popup (r-lg, surface-2). A focus trap: nothing behind it is reachable; focus returns on close. */
export function Dialog(props: DialogProps) {
  useBack(() => {
    props.onClose();
    return true;
  });
  const initial = props.initial || props.actions[0].id;
  return (
    <FocusScope trap initial={"dlg-" + initial}>
      <div class="dialog-backdrop">
        <div class="dialog" role="dialog" aria-label={props.title}>
          <h2 class="dialog-title">{props.title}</h2>
          {props.text ? <div class="dialog-text">{props.text}</div> : null}
          <FocusZone id="dialog" kind={props.stack ? "column" : "row"} leave="none">
            <div class={"dialog-actions" + (props.stack ? " is-stack" : "")}>
              {props.actions.map((a) => (
                <Button
                  key={a.id}
                  id={"dlg-" + a.id}
                  primary={a.primary}
                  block={props.stack}
                  autoFocus={a.id === initial}
                  onEnter={a.onSelect}
                >
                  {a.label}
                </Button>
              ))}
            </div>
          </FocusZone>
        </div>
      </div>
    </FocusScope>
  );
}
