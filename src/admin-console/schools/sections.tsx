import { useState } from "react";
import {
  Box,
  Button,
  Card,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Divider,
  Stack,
  Switch,
  TextField,
  Typography,
  Pagination,
} from "@mui/material";
import { useGetList, useNotify } from "react-admin";
import { ReaderLogins } from "../reader-logins.tsx";
import type { AdminReader } from "../types.ts";
import { requireSchool, type School, type Student } from "./model.ts";
import { registrationHref, useSchools } from "./management.tsx";

const date = (iso: string) => new Date(iso).toLocaleDateString("zh-CN");
const dateTime = (iso: string) => new Date(iso).toLocaleString("zh-CN", { hour12: false });
const row = {
  px: { xs: 2, sm: 3 },
  py: 1.5,
  borderBottom: 1,
  borderColor: "divider",
  "&:last-child": { borderBottom: 0 },
};
function History({ student }: { student: Student }) {
  const { data, isPending, isError } = useGetList<AdminReader>("readers", {
    filter: { q: student.uid },
    pagination: { page: 1, perPage: 20 },
    sort: { field: "createdAt", order: "DESC" },
  });
  const match = data?.find((x) => x.uid === student.uid);
  if (match) return <ReaderLogins id={match.id} formatDate={dateTime} />;
  return (
    <Typography color="text.secondary">
      {isPending ? "读取中…" : isError ? "读取失败" : "暂无登录记录"}
    </Typography>
  );
}
export function Students({ school }: { school: School }) {
  const { students } = useSchools();
  const [query, search] = useState("");
  const [page, setPage] = useState(1);
  const [selected, select] = useState<Student | null>(null);
  const rows = students.filter(
    (u) => u.schoolId === school.id && (u.name + u.uid).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const last = Math.ceil(rows.length / 10);
  const offset = Math.max(0, Math.min(page, last) - 1) * 10;
  const columns = {
    display: "grid",
    alignItems: "center",
    gap: 1,
    gridTemplateColumns: { xs: "1fr auto", sm: "minmax(155px,1.35fr) 1fr 1fr 1fr 92px" },
  };
  return (
    <Card>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        alignItems={{ sm: "center" }}
        gap={1.25}
        justifyContent="space-between"
        sx={{ ...row, py: 2 }}
      >
        <Typography variant="h6">在校学生 · {rows.length} 人</Typography>
        <TextField
          value={query}
          type="search"
          onChange={(e) => {
            search(e.target.value);
            setPage(1);
          }}
          slotProps={{ htmlInput: { "aria-label": "搜索昵称或 UID" } }}
          placeholder="搜索昵称或 UID"
        />
      </Stack>
      <Box
        sx={{
          ...row,
          ...columns,
          display: { xs: "none", sm: "grid" },
          color: "text.secondary",
          fontWeight: 600,
          fontSize: 13,
          bgcolor: "action.hover",
        }}
      >
        <span>昵称</span>
        <span>UID</span>
        <span>加入日期</span>
        <span>阅读权限</span>
        <Box textAlign="right">操作</Box>
      </Box>
      {rows.slice(offset, offset + 10).map((u) => (
        <Box key={u.uid} sx={{ ...row, ...columns, py: 1.1 }}>
          <Typography fontWeight={600} sx={{ overflowWrap: "anywhere" }}>
            {u.name}
          </Typography>
          <Typography color="text.secondary" sx={{ fontVariantNumeric: "tabular-nums" }}>
            <Box component="span" sx={{ display: { xs: "inline", sm: "none" } }}>
              UID{" "}
            </Box>
            {u.uid}
          </Typography>
          <Typography color="text.secondary">{date(u.joined)}</Typography>
          <Typography>{school.free ? "学校免费阅读" : u.vip ? "个人 VIP" : "普通阅读"}</Typography>
          <Button
            sx={{ justifySelf: "end", mr: -1, gridColumn: { xs: "1/-1", sm: "auto" } }}
            onClick={() => select(u)}
          >
            登录记录
          </Button>
        </Box>
      ))}
      {!rows.length && (
        <Typography textAlign="center" color="text.secondary" p={4}>
          {query ? "没有找到匹配的学生" : "暂无学生，分享专属链接后即可注册。"}
        </Typography>
      )}
      {last > 1 && (
        <Pagination
          count={last}
          page={Math.min(page, last)}
          onChange={(_, p) => setPage(p)}
          shape="rounded"
          sx={{ display: "flex", justifyContent: "end", p: 1.75 }}
        />
      )}
      <Dialog open={!!selected} onClose={() => select(null)} maxWidth="sm" fullWidth>
        <DialogTitle>
          {selected?.name} · UID {selected?.uid}
        </DialogTitle>
        <DialogContent>{selected && <History student={selected} />}</DialogContent>
        <DialogActions>
          <Button onClick={() => select(null)}>关闭</Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}

export function Applications({ school }: { school: School }) {
  const state = useSchools();
  const notify = useNotify();
  const requests = state.requests.filter((x) => x.from === school.id);
  async function handle(id: string, approve: boolean) {
    try {
      await state.save({ action: "review", requestId: id, approve });
      notify(approve ? "申请已通过" : "已驳回申请", { type: "success" });
    } catch (e) {
      notify(e instanceof Error ? e.message : "申请处理失败", { type: "warning" });
    }
  }
  return (
    <Card>
      <Typography sx={{ ...row, py: 2.25 }} variant="h6">
        学校归属变更
      </Typography>
      {requests.map((r) => {
        const u = state.students.find((x) => x.uid === r.uid);
        return (
          <Stack
            key={r.id}
            direction={{ xs: "column", sm: "row" }}
            alignItems={{ sm: "center" }}
            gap={1.5}
            sx={{ ...row, py: 2 }}
          >
            <Box flex={1}>
              <Typography fontWeight={630}>
                {u?.name} · UID {r.uid}
              </Typography>
              <Typography color="text.secondary" mt={0.5}>
                {dateTime(r.date)}
              </Typography>
            </Box>
            <Typography flex={1.3}>
              {r.to ? "申请转入" + requireSchool(state, r.to).name : "申请解除学校归属"}
            </Typography>
            {r.status === "pending" ? (
              <Stack direction="row" gap={1}>
                <Button
                  disabled={state.saving}
                  variant="outlined"
                  color="inherit"
                  onClick={() => handle(r.id, false)}
                >
                  驳回
                </Button>
                <Button disabled={state.saving} variant="contained" onClick={() => handle(r.id, true)}>
                  通过申请
                </Button>
              </Stack>
            ) : (
              <Typography color="text.secondary">{r.status === "approved" ? "已通过" : "已驳回"}</Typography>
            )}
          </Stack>
        );
      })}
      {!requests.length && (
        <Typography textAlign="center" color="text.secondary" p={4}>
          暂无变更申请
        </Typography>
      )}
    </Card>
  );
}
export function Settings({ school }: { school: School }) {
  const notify = useNotify();
  const { save, saving } = useSchools();
  const [rotate, show] = useState(false);
  async function change(field: "free" | "enabled" | "rotate", checked: boolean) {
    try {
      await save({ action: "settings", schoolId: school.id, [field]: checked });
      show(false);
      const feedback =
        field === "rotate"
          ? "已生成新链接"
          : (field === "free" ? "学校免费阅读" : "注册入口") + (checked ? "已开启" : "已关闭");
      notify(feedback, { type: "success" });
    } catch (error) {
      notify(error instanceof Error ? error.message : "保存失败", { type: "warning" });
    }
  }
  return (
    <Card>
      <Stack spacing={1.75} p={{ xs: 2, md: 3 }}>
        <Stack direction="row" gap={2} alignItems="center" justifyContent="space-between">
          <Box>
            <Typography variant="h6">学校注册入口</Typography>
            <Typography color="text.secondary" mt={0.5}>
              通过此链接新注册的账号将自动归入该校。停用不影响已加入的学生。
            </Typography>
          </Box>
          <Switch
            disabled={saving}
            checked={school.enabled}
            slotProps={{ input: { "aria-label": "学校注册入口" } }}
            onChange={(_, v) => change("enabled", v)}
          />
        </Stack>
        <Stack direction={{ xs: "column", sm: "row" }} gap={1}>
          <TextField
            sx={{ flex: 1 }}
            value={location.origin + registrationHref(school.code)}
            slotProps={{ input: { readOnly: true }, htmlInput: { "aria-label": "学校专属链接" } }}
            onFocus={(e) => e.target.select()}
          />
          <Button disabled={saving} variant="outlined" onClick={() => show(true)}>
            重新生成链接
          </Button>
        </Stack>
      </Stack>
      <Divider />
      <Stack direction="row" gap={2} alignItems="center" justifyContent="space-between" p={{ xs: 2, md: 3 }}>
        <Box>
          <Typography variant="h6">学校免费阅读</Typography>
          <Typography color="text.secondary" mt={0.5}>
            开启后，本校现有和新加入的学生均可免费阅读未屏蔽的 VIP 书籍。
          </Typography>
          <Typography color="text.secondary" mt={0.5}>
            关闭后恢复个人阅读权限，个人 VIP 有效期不变。
          </Typography>
        </Box>
        <Switch
          disabled={saving}
          checked={school.free}
          slotProps={{ input: { "aria-label": "学校免费阅读" } }}
          onChange={(_, v) => change("free", v)}
        />
      </Stack>
      <Dialog
        open={rotate}
        onClose={() => {
          if (!saving) show(false);
        }}
        maxWidth="xs"
      >
        <DialogTitle>重新生成注册链接？</DialogTitle>
        <DialogContent>旧链接将立即失效。已加入的学生不受影响。</DialogContent>
        <DialogActions>
          <Button disabled={saving} onClick={() => show(false)}>
            取消
          </Button>
          <Button variant="contained" disabled={saving} onClick={() => change("rotate", true)}>
            确认更换
          </Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
