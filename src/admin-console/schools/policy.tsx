import { useState } from "react";
import {
  Box,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogActions,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useNotify } from "react-admin";
import { useBlocker } from "react-router-dom";
import { isBlocked, kinds, pageLabels, parentPage, type School, type Page } from "./model.ts";
import { useSchools } from "./management.tsx";
import { blockedItems } from "./api.ts";

export function SchoolPolicy({ school }: { school: School }) {
  const { items, save: submit, saving } = useSchools();
  const [query, search] = useState("");
  const [type, filter] = useState("all");
  const [pages, changePages] = useState<Page[]>(school.pages);
  const [edits, change] = useState<Record<string, boolean>>({});
  const notify = useNotify();
  const count =
    Object.keys(edits).length +
    Object.keys(pageLabels).filter((p) => pages.includes(p as Page) !== school.pages.includes(p as Page))
      .length;
  const rows = items.filter(
    (x) => (type === "all" || x.kind === type) && x.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  async function save() {
    const next = await submit({
      action: "policy",
      schoolId: school.id,
      pages,
      blocked: blockedItems(items, school.id, edits),
    });
    changePages(next.schools.find((s) => s.id === school.id)?.pages ?? pages);
    change({});
    notify("已保存" + school.name + "的内容权限", { type: "success" });
  }
  return (
    <Stack gap={2}>
      <Card sx={{ p: { xs: 2, md: 2.5 } }}>
        <Typography variant="h6">屏蔽页面</Typography>
        <Typography color="text.secondary" mt={0.5}>
          勾选后，整页及其内容均对本校学生隐藏，个人 VIP 也不例外。
        </Typography>
        <Stack direction="row" flexWrap="wrap" columnGap={2} mt={1}>
          {(Object.keys(pageLabels) as Page[]).map((k) => (
            <FormControlLabel
              key={k}
              label={pageLabels[k]}
              control={
                <Checkbox
                  disabled={saving}
                  checked={pages.includes(k)}
                  onChange={(_, c) => changePages(c ? [...pages, k] : pages.filter((p) => p !== k))}
                />
              }
            />
          ))}
        </Stack>
      </Card>
      <Card>
        <Stack
          direction={{ xs: "column", md: "row" }}
          sx={{ p: { xs: 2, md: 2.5 } }}
          gap={1.5}
          justifyContent="space-between"
          alignItems={{ md: "center" }}
        >
          <Box>
            <Typography variant="h6">屏蔽单项内容</Typography>
            <Typography color="text.secondary" mt={0.5}>
              勾选屏蔽，取消勾选开放。书籍按整本设置。
            </Typography>
          </Box>
          <Stack direction="row" gap={1}>
            <TextField
              select
              sx={{ minWidth: 106 }}
              value={type}
              onChange={(e) => filter(e.target.value)}
              slotProps={{ select: { SelectDisplayProps: { "aria-label": "内容类型" } } }}
            >
              <MenuItem value="all">全部类型</MenuItem>
              {Object.entries(kinds).map(([k, v]) => (
                <MenuItem key={k} value={k}>
                  {v}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="搜索内容名称"
              slotProps={{ htmlInput: { "aria-label": "搜索内容名称" } }}
            />
          </Stack>
        </Stack>
        {rows.map((entry) => {
          const page = parentPage[entry.kind];
          const locked = pages.includes(page);
          const old = isBlocked(entry, school.id);
          const blocked = locked || (edits[entry.id] ?? old);
          return (
            <Box
              key={entry.id}
              component="label"
              sx={{
                display: "flex",
                alignItems: "center",
                gap: { xs: 1, sm: 2 },
                px: { xs: 1, sm: 2 },
                py: 0.85,
                borderTop: 1,
                borderColor: "divider",
                cursor: locked ? "default" : "pointer",
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              <Checkbox
                disabled={locked || saving}
                checked={blocked}
                slotProps={{ input: { "aria-label": "屏蔽" + entry.title } }}
                onChange={(_, c) => {
                  const changes = { ...edits };
                  if (c === old) delete changes[entry.id];
                  else changes[entry.id] = c;
                  change(changes);
                }}
              />
              <Typography color="text.secondary" sx={{ minWidth: 36, fontSize: 13 }}>
                {kinds[entry.kind]}
              </Typography>
              <Typography flex={1} sx={{ overflowWrap: "anywhere" }}>
                {entry.title}
                {entry.vip && (
                  <Box component="span" sx={{ ml: 1, color: "text.secondary", fontSize: 12 }}>
                    VIP
                  </Box>
                )}
              </Typography>
              <Typography
                color={blocked ? "primary" : "text.secondary"}
                sx={{
                  minWidth: 46,
                  maxWidth: { xs: 65, sm: 210 },
                  fontSize: 13,
                  textAlign: "right",
                  pr: { sm: 1 },
                }}
              >
                {locked ? "页面已屏蔽" : blocked ? (entry.blocked === null ? "暂未开放" : "已屏蔽") : "可见"}
              </Typography>
            </Box>
          );
        })}
        {!rows.length && (
          <Typography p={4} textAlign="center" color="text.secondary">
            没有找到匹配的内容
          </Typography>
        )}
      </Card>
      <PolicyActions
        count={count}
        save={save}
        reset={() => {
          change({});
          changePages(school.pages);
        }}
      />
    </Stack>
  );
}

export function PolicyActions({
  count,
  save,
  reset,
}: {
  count: number;
  save: () => Promise<void>;
  reset: () => void;
}) {
  const blocker = useBlocker(count > 0);
  const { saving } = useSchools();
  const notify = useNotify();
  async function commit() {
    try {
      await save();
      if (blocker.state === "blocked") blocker.proceed();
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存失败", { type: "warning" });
    }
  }
  return (
    <>
      <Stack
        direction="row"
        justifyContent="flex-end"
        alignItems="center"
        spacing={1}
        sx={{
          position: count ? "sticky" : "static",
          bottom: 0,
          bgcolor: "background.default",
          zIndex: 1,
          py: 1.5,
        }}
      >
        {!!count && (
          <Typography mr="auto" color="text.secondary" variant="body2">
            {count} 项待保存
          </Typography>
        )}
        <Button color="inherit" disabled={!count || saving} onClick={reset}>
          取消修改
        </Button>
        <Button variant="contained" disabled={!count || saving} onClick={commit}>
          保存权限
        </Button>
      </Stack>
      {blocker.state === "blocked" && <Unsaved save={commit} leave={blocker.proceed} stay={blocker.reset} />}
    </>
  );
}
function Unsaved({ save, leave, stay }: { save: () => void; leave: () => void; stay: () => void }) {
  const { saving } = useSchools();
  return (
    <Dialog
      open
      onClose={() => {
        if (!saving) stay();
      }}
    >
      <DialogTitle>权限有修改，保存后离开？</DialogTitle>
      <DialogActions>
        <Button color="inherit" disabled={saving} onClick={stay}>
          继续编辑
        </Button>
        <Button disabled={saving} onClick={leave}>
          放弃修改
        </Button>
        <Button disabled={saving} variant="contained" onClick={save}>
          保存并离开
        </Button>
      </DialogActions>
    </Dialog>
  );
}
