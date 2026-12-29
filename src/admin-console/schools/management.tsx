import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Button, Typography } from "@mui/material";
import { createSchoolApi, type SchoolAction, type SchoolSnapshot } from "./api.ts";

declare const __SANSPHASE_ADMIN_PREVIEW__: boolean;

export function registrationHref(code: string) {
  return __SANSPHASE_ADMIN_PREVIEW__
    ? "/register/" + encodeURIComponent(code)
    : "/account?mode=register&school=" + encodeURIComponent(code);
}

type Management = SchoolSnapshot & {
  saving: boolean;
  save: (action: SchoolAction) => Promise<SchoolSnapshot>;
};
const Context = createContext<Management | null>(null);
export function useSchools() {
  const management = useContext(Context);
  if (!management) throw Error("学校管理尚未加载。");
  return management;
}

export function LoadSchools<T>({
  load,
  children,
}: {
  load: (signal: AbortSignal, change: (data: T) => void) => Promise<T>;
  children: (data: T, change: (data: T) => void) => ReactNode;
}) {
  const [state, set] = useState<T>();
  const [error, report] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const change = (data: T) => {
      if (!controller.signal.aborted) set(data);
    };
    void load(controller.signal, change).then(change, (reason: unknown) => {
      if (!controller.signal.aborted) report(reason instanceof Error ? reason.message : "读取失败。");
    });
    return () => controller.abort();
  }, [attempt, load]);
  if (error)
    return (
      <Alert
        severity="error"
        action={
          <Button
            color="inherit"
            onClick={() => {
              report("");
              retry((n) => n + 1);
            }}
          >
            重新读取
          </Button>
        }
      >
        {error}
      </Alert>
    );
  if (!state)
    return (
      <Typography role="status" p={2}>
        正在读取…
      </Typography>
    );
  return children(state, set);
}

async function loadState(signal: AbortSignal, change: (state: SchoolSnapshot) => void) {
  if (__SANSPHASE_ADMIN_PREVIEW__) {
    const preview = await import("./store.ts");
    const state = () => ({ ...preview.getState(), revision: 0 });
    if (!signal.aborted)
      signal.addEventListener(
        "abort",
        preview.subscribe(() => change(state())),
        { once: true },
      );
    return state();
  }
  return createSchoolApi().load(signal);
}

// Keep the author roster in memory only while this authenticated route is mounted.
export function SchoolProvider({ children }: { children: ReactNode }) {
  const [saving, pending] = useState(false);
  const busy = useRef(false);
  return (
    <LoadSchools load={loadState}>
      {(state, update) => {
        async function save(action: SchoolAction) {
          if (busy.current) throw Error("正在保存，请稍候。");
          busy.current = true;
          pending(true);
          try {
            const next = __SANSPHASE_ADMIN_PREVIEW__
              ? (await import("./store.ts")).simulate(action)
              : await createSchoolApi().save(state.revision, action);
            update(next);
            return next;
          } finally {
            busy.current = false;
            pending(false);
          }
        }
        return <Context.Provider value={{ ...state, save, saving }}>{children}</Context.Provider>;
      }}
    </LoadSchools>
  );
}
