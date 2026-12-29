import { useState } from "react";
import {
  Box,
  Button,
  Card,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import Add from "@mui/icons-material/Add";
import ArrowBack from "@mui/icons-material/ArrowBack";
import East from "@mui/icons-material/East";
import LinkIcon from "@mui/icons-material/Link";
import OpenInNew from "@mui/icons-material/OpenInNew";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import Search from "@mui/icons-material/Search";
import { Title, useNotify } from "react-admin";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { School } from "./model.ts";
import { registrationHref, SchoolProvider, useSchools } from "./management.tsx";
import { SchoolPolicy } from "./policy.tsx";
import { SchoolCommunityPolicy } from "./community-policy.tsx";
import { Applications, Settings, Students } from "./sections.tsx";

const href = (school: School) => "/schools/" + school.id;

function CopyLink({ school }: { school: School }) {
  const notify = useNotify();
  return (
    <Button
      disabled={!school.enabled}
      startIcon={<LinkIcon />}
      aria-label={"复制" + school.name + "注册链接"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(location.origin + registrationHref(school.code));
          notify("注册链接已复制", { type: "success" });
        } catch {
          notify("浏览器未允许复制，可在学校设置中选中链接复制。", { type: "warning" });
        }
      }}
    >
      复制链接
    </Button>
  );
}

function SchoolDirectory() {
  const { schools, students, requests, save, saving } = useSchools();
  const [query, search] = useState("");
  const [creating, show] = useState(false);
  const [name, rename] = useState("");
  const [error, showError] = useState("");
  const navigate = useNavigate();
  const rows = schools.filter((x) => x.name.toLowerCase().includes(query.trim().toLowerCase()));
  const pending = requests.filter((x) => x.status === "pending");
  const grid = {
    display: "grid",
    gridTemplateColumns: {
      xs: "1fr 1fr 1fr",
      md: "minmax(210px,2.3fr) repeat(4,minmax(70px,1fr)) minmax(175px,1.5fr)",
    },
    alignItems: "center",
    gap: 1,
    px: { xs: 2, md: 3 },
  };
  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center" mb={2.75}>
        <Typography variant="h4" component="h1">
          学校管理
        </Typography>
        <Button
          variant="contained"
          startIcon={<Add />}
          onClick={() => {
            rename("");
            showError("");
            show(true);
          }}
        >
          新增学校
        </Button>
      </Stack>
      <Card
        component="dl"
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(4,1fr)" },
          m: 0,
          mb: 3,
          gap: "1px",
          bgcolor: "divider",
        }}
      >
        {(
          [
            ["合作学校", schools.length],
            ["在校学生", students.filter((u) => u.schoolId).length],
            ["待处理申请", pending.length],
            ["免费阅读已开启", schools.filter((a) => a.free).length],
          ] as const
        ).map(([key, value]) => (
          <Box key={key} sx={{ px: { xs: 2, md: 3 }, py: 2.25, bgcolor: "background.paper" }}>
            <Typography component="dt" color="text.secondary">
              {key}
            </Typography>
            <Typography
              component="dd"
              sx={{
                m: 0,
                mt: 0.5,
                fontWeight: 670,
                fontSize: 29,
                lineHeight: 1.25,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {value}
            </Typography>
          </Box>
        ))}
      </Card>
      <Card component="section" aria-label="学校列表">
        <Stack
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          alignItems={{ sm: "center" }}
          gap={1.5}
          px={{ xs: 2, md: 3 }}
          py={2}
        >
          <Typography component="h2" variant="h6">
            合作学校
          </Typography>
          <TextField
            type="search"
            value={query}
            placeholder="搜索学校名称"
            onChange={(e) => search(e.target.value)}
            slotProps={{
              htmlInput: { "aria-label": "搜索学校名称" },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Search fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Stack>
        <Box
          sx={{
            ...grid,
            display: { xs: "none", md: "grid" },
            bgcolor: "action.hover",
            borderBlock: "1px solid",
            borderColor: "divider",
            py: 1.5,
            fontSize: 13,
            fontWeight: 600,
            color: "text.secondary",
          }}
        >
          {["学校名称", "学生人数", "待处理申请", "免费阅读", "注册入口", "操作"].map((h, i) => (
            <Box key={h} textAlign={i === 5 ? "right" : "left"}>
              {h}
            </Box>
          ))}
        </Box>
        {rows.map((a) => {
          const count = pending.filter((r) => r.from === a.id).length;
          return (
            <Box
              key={a.id}
              sx={{
                ...grid,
                py: 2,
                borderBottom: 1,
                borderColor: "divider",
                "&:last-child": { borderBottom: 0 },
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              <Stack
                component={Link}
                to={href(a)}
                direction="row"
                gap={1.5}
                alignItems="center"
                sx={{
                  gridColumn: { xs: "1/-1", md: "auto" },
                  color: "text.primary",
                  textDecoration: "none",
                  "&:hover": { color: "primary.main" },
                }}
              >
                <Box
                  sx={{
                    bgcolor: "action.selected",
                    color: "primary.main",
                    p: 1,
                    display: "flex",
                    borderRadius: 1,
                  }}
                >
                  <SchoolOutlined />
                </Box>
                <Typography fontSize={15} fontWeight={650} sx={{ overflowWrap: "anywhere" }}>
                  {a.name}
                </Typography>
              </Stack>
              <Typography fontWeight={550}>
                {students.filter((u) => u.schoolId === a.id).length} 人
              </Typography>
              <Typography
                component={Link}
                to={href(a) + "/requests"}
                color={count ? "primary" : "text.secondary"}
                sx={{ textDecoration: "none" }}
              >
                {count}{" "}
                <Box component="span" sx={{ display: { xs: "inline", md: "none" } }}>
                  待处理
                </Box>
              </Typography>
              <Typography color={a.free ? "success.main" : "text.secondary"}>
                <Box component="span" sx={{ display: { xs: "inline", md: "none" } }}>
                  免费阅读
                </Box>
                {a.free ? "已开启" : "未开启"}
              </Typography>
              <Typography
                sx={{ gridColumn: { xs: "1/-1", md: "auto" } }}
                color={a.enabled ? "text.primary" : "text.secondary"}
              >
                <Box
                  component="span"
                  sx={{
                    display: "inline-block",
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    mr: 1,
                    bgcolor: a.enabled ? "success.main" : "text.disabled",
                  }}
                />
                <Box component="span" sx={{ display: { xs: "inline", md: "none" } }}>
                  注册入口
                </Box>
                {a.enabled ? "正常" : "已停用"}
              </Typography>
              <Stack
                direction="row"
                justifyContent={{ xs: "space-between", md: "flex-end" }}
                gap={0.75}
                sx={{ gridColumn: { xs: "1/-1", md: "auto" }, whiteSpace: "nowrap" }}
              >
                <CopyLink school={a} />
                <Button component={Link} to={href(a)} endIcon={<East />} variant="outlined">
                  管理
                </Button>
              </Stack>
            </Box>
          );
        })}
        {!rows.length && (
          <Typography textAlign="center" p={4} color="text.secondary">
            没有找到这所学校
          </Typography>
        )}
      </Card>
      <Dialog
        open={creating}
        onClose={() => {
          if (!saving) show(false);
        }}
        fullWidth
        maxWidth="xs"
        aria-labelledby="new-school"
      >
        <Box
          component="form"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const next = await save({ action: "create", name: name.trim() });
              const school = next.schools.find((a) => !schools.some((existing) => a.id === existing.id));
              if (!school) throw Error("未找到新建学校，请刷新后核对。");
              show(false);
              navigate(href(school) + "/settings");
            } catch (err) {
              showError(err instanceof Error ? err.message : "创建失败");
            }
          }}
        >
          <DialogTitle id="new-school">新增学校</DialogTitle>
          <DialogContent>
            <TextField
              autoFocus
              fullWidth
              label="学校全称"
              disabled={saving}
              sx={{ mt: 1 }}
              value={name}
              onChange={(e) => {
                rename(e.target.value);
                showError("");
              }}
              error={!!error}
              helperText={error || "创建后自动生成专属注册链接，免费阅读默认关闭。"}
            />
          </DialogContent>
          <DialogActions>
            <Button disabled={saving} onClick={() => show(false)}>
              取消
            </Button>
            <Button disabled={saving || !name.trim()} type="submit" variant="contained">
              创建学校
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </>
  );
}

function SchoolDetail({ school, section }: { school: School; section: string }) {
  const { requests } = useSchools();
  const num = requests.filter((x) => x.from === school.id && x.status === "pending").length;
  const tabs = [
    ["students", "学生管理"],
    ["policy", "内容权限"],
    ["community", "社区权限"],
    ["requests", "申请管理" + (num ? " · " + num : "")],
    ["settings", "学校设置"],
  ];
  const tab = tabs.some(([k]) => k === section) ? section : "students";
  return (
    <>
      <Button
        component={Link}
        to="/schools"
        size="small"
        startIcon={<ArrowBack />}
        sx={{ mb: 1, ml: -0.5, color: "text.secondary" }}
      >
        学校管理
      </Button>
      <Stack
        justifyContent="space-between"
        alignItems={{ sm: "center" }}
        gap={1}
        direction={{ xs: "column", sm: "row" }}
      >
        <Typography component="h1" variant="h4" sx={{ overflowWrap: "anywhere" }}>
          {school.name}
        </Typography>
        <Stack direction="row" gap={1} sx={{ flexShrink: 0 }}>
          <CopyLink school={school} />
          <Button
            disabled={!school.enabled}
            href={registrationHref(school.code)}
            target="_blank"
            rel="noopener"
            startIcon={<OpenInNew />}
            variant="outlined"
          >
            打开注册页
          </Button>
        </Stack>
      </Stack>
      <Tabs
        value={tab}
        aria-label="学校管理功能"
        variant="scrollable"
        scrollButtons="auto"
        sx={{
          mt: 2,
          mb: 2.5,
          borderBottom: 1,
          borderColor: "divider",
          "& .MuiTab-root": { minWidth: 0, px: { xs: 1, sm: 2.5 }, fontSize: { xs: 13, sm: 14 } },
        }}
      >
        {tabs.map(([k, label]) => (
          <Tab key={k} value={k} component={Link} to={href(school) + "/" + k} label={label} />
        ))}
      </Tabs>
      {tab === "students" ? (
        <Students school={school} />
      ) : tab === "policy" ? (
        <SchoolPolicy school={school} />
      ) : tab === "community" ? (
        <SchoolCommunityPolicy school={school} />
      ) : tab === "requests" ? (
        <Applications school={school} />
      ) : (
        <Settings school={school} />
      )}
    </>
  );
}

function SchoolRoute() {
  const { schools } = useSchools();
  const [id, tab] = (useParams()["*"] || "").split("/");
  const school = schools.find((x) => x.id === id);
  return (
    <Box sx={{ maxWidth: 1160, width: "100%", pt: { xs: 2, md: 4 }, pb: 2 }}>
      <Title title="学校管理" />
      {school ? <SchoolDetail school={school} section={tab} key={school.id} /> : <SchoolDirectory />}
    </Box>
  );
}

export default function SchoolManagement() {
  return (
    <SchoolProvider>
      <SchoolRoute />
    </SchoolProvider>
  );
}
