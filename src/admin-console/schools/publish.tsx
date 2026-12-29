import { useState, type ReactNode } from "react";
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Typography,
} from "@mui/material";
import type { PublishDecision, PublishTarget } from "../../author-entry.mjs";
import { isBlocked, pageLabels, parentPage, type Entry, type School } from "./model.ts";
import { createSchoolApi } from "./api.ts";

declare const __SANSPHASE_ADMIN_PREVIEW__: boolean;

const entryKinds = new Map<string, Entry["kind"]>([
  ["articles", "article"],
  ["works", "work"],
  ["software", "software"],
  ["resources", "guide"],
  ["resource-center", "book"],
]);

function PublishRange({
  title,
  kind,
  schools,
  initial,
  existing,
  finish,
}: {
  title: string;
  kind: Entry["kind"];
  schools: School[];
  initial: string[];
  existing: boolean;
  finish: (blocked: string[] | null) => void;
}) {
  const [blocked, setBlocked] = useState(initial);
  const [chosen, choose] = useState(false);
  function select(ids: string[]) {
    setBlocked(ids);
    choose(true);
  }
  const page = parentPage[kind];
  return (
    <Dialog open fullWidth maxWidth="xs" aria-labelledby="publish-range-title" onClose={() => finish(null)}>
      <DialogTitle id="publish-range-title">确认学校访问范围</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, mb: 2 }}>
          勾选要屏蔽的学校。未勾选的学校仍遵守栏目权限。
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mb: 1 }}>
          <Button size="small" onClick={() => select([])}>
            不额外屏蔽
          </Button>
          {!!schools.length && (
            <Button size="small" onClick={() => select(schools.map((s) => s.id))}>
              全部屏蔽
            </Button>
          )}
          {existing && (
            <Button size="small" onClick={() => select(initial)}>
              沿用当前范围
            </Button>
          )}
        </Box>
        {schools.map((school) => (
          <FormControlLabel
            key={school.id}
            sx={{
              display: "flex",
              m: 0,
              py: 0.25,
              borderTop: 1,
              borderColor: "divider",
              overflowWrap: "anywhere",
            }}
            control={
              <Checkbox
                size="small"
                checked={blocked.includes(school.id)}
                onChange={(_, checked) =>
                  select(checked ? [...blocked, school.id] : blocked.filter((id) => id !== school.id))
                }
              />
            }
            label={
              <>
                {school.name}
                {school.pages.includes(page) && (
                  <Typography component="span" display="block" color="text.secondary" variant="caption">
                    已屏蔽「{pageLabels[page]}」整栏
                  </Typography>
                )}
              </>
            }
          />
        ))}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, flexWrap: "wrap" }}>
        <Box sx={{ mr: "auto", typography: "body2", color: "text.secondary" }} role="status">
          {!chosen
            ? "请选择学校访问范围"
            : blocked.length
              ? `屏蔽 ${blocked.length} 所学校`
              : "不额外屏蔽学校"}
        </Box>
        <Button onClick={() => finish(null)}>取消</Button>
        <Button variant="contained" disabled={!chosen} onClick={() => finish(blocked)}>
          确认发布
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export async function confirmPublication(
  target: PublishTarget,
  signal: AbortSignal,
  render: (node: ReactNode) => void,
): Promise<PublishDecision | null> {
  if (signal.aborted) return null;
  const kind = entryKinds.get(target.kind);
  if (!kind) return {};
  const preview = __SANSPHASE_ADMIN_PREVIEW__ ? await import("./store.ts") : null;
  const state = preview ? { ...preview.getState(), revision: 0 } : await createSchoolApi().load(signal);
  if (signal.aborted) return null;
  const { schools, items } = state;
  const existing =
    items.find((item) => item.id === target.id) ??
    (preview &&
      items.find(
        (item) => item.title === target.previousTitle && item.kind === kind && item.id.startsWith("demo-"),
      ));
  const initial = schools
    .filter((school) => existing && isBlocked(existing, school.id))
    .map((school) => school.id);
  const blocked = await new Promise<string[] | null>((resolve) => {
    const cancel = () => finish(null);
    function finish(value: string[] | null) {
      signal.removeEventListener("abort", cancel);
      render(null);
      resolve(value);
    }
    signal.addEventListener("abort", cancel, { once: true });
    render(
      <PublishRange
        title={target.title}
        kind={kind}
        schools={schools}
        initial={initial}
        existing={!!existing}
        finish={finish}
      />,
    );
  });
  if (blocked === null || signal.aborted) return null;
  if (!preview) return { scope: { schoolBlocks: blocked, schoolRevision: state.revision } };
  return {
    afterPublish: (saved) =>
      preview.publishEntry(
        {
          id: String(saved.id),
          previousId: existing?.id,
          title: saved.title,
          kind,
          vip: kind === "book" && saved.vip_only === true,
        },
        blocked,
      ),
  };
}
