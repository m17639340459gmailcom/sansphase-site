import { useState } from "react";
import { Box, Button, MenuItem, Stack, Tab, Tabs, TextField, Typography } from "@mui/material";
import { validReaderNickname } from "../../reader-policy.ts";
import { readingAccess, type Student } from "./model.ts";
import { registerStudent, requestMove, useSchools } from "./store.ts";
import { communityViewFor } from "./community.ts";

const narrow = "@media (max-width: 760px)";
const sampleEmail = "student@example.test";

function Signup({ code, complete }: { code: string; complete: (uid: string) => void }) {
  const [name, setName] = useState("校园读者");
  const [verify, setVerify] = useState(false);
  const [error, setError] = useState("");
  const examples = verify
    ? [
        ["邮箱", sampleEmail],
        ["邮箱验证码", "123456"],
      ]
    : [
        ["邮箱", sampleEmail],
        ["联系手机号", "1•• •••• ••••"],
        ["密码", "••••••••"],
      ];

  return (
    <Stack
      component="form"
      spacing={2}
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        const nickname = name.trim().normalize("NFC");
        if (!validReaderNickname(nickname)) {
          setError("昵称需为 2 至 8 个可见字符。");
          return;
        }
        if (!verify) {
          setVerify(true);
          return;
        }
        try {
          complete(registerStudent(code, nickname));
        } catch (reason) {
          setVerify(false);
          setError(reason instanceof Error ? reason.message : "注册失败，请重试。");
        }
      }}
    >
      <Typography variant="h4" component="h1">
        {verify ? "验证注册邮箱" : "注册账号"}
      </Typography>
      <Typography color="text.secondary" variant="body2">
        {verify ? "验证码已模拟填入，无需收取邮件。" : "本地演示仅需填写昵称，其余均为示例。"}
      </Typography>
      {!verify && (
        <TextField
          label="昵称（2–8 个字符）"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError("");
          }}
          slotProps={{ htmlInput: { maxLength: 128 } }}
          error={!!error}
        />
      )}
      {examples.map(([label, value]) => (
        <TextField
          key={label}
          label={label}
          value={value}
          slotProps={{ input: { readOnly: true } }}
          sx={{ "& input": { color: "text.secondary", bgcolor: "action.hover" } }}
        />
      ))}
      {error && (
        <Typography role="alert" color="error">
          {error}
        </Typography>
      )}
      <Button type="submit" variant="contained" size="large">
        {verify ? "验证并创建账号" : "模拟获取邮箱验证码"}
      </Button>
      {verify && (
        <Button type="button" onClick={() => setVerify(false)}>
          返回修改
        </Button>
      )}
    </Stack>
  );
}

function ChangeSchool({ student }: { student: Student }) {
  const { schools, requests } = useSchools();
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const pending = requests.some((r) => r.uid === student.uid && r.status === "pending");
  if (pending)
    return (
      <Typography role="status" color="primary">
        变更申请已提交，等待管理员确认。
      </Typography>
    );
  return (
    <Stack spacing={1.5} sx={{ maxWidth: 375 }}>
      <TextField
        select
        label="申请变更学校"
        value={target}
        onChange={(e) => {
          setTarget(e.target.value);
          setError("");
        }}
      >
        {schools
          .filter((s) => s.id !== student.schoolId)
          .map((s) => (
            <MenuItem key={s.id} value={s.id}>
              {s.name}
            </MenuItem>
          ))}
        <MenuItem value="leave">解除学校归属</MenuItem>
      </TextField>
      {error && (
        <Typography role="alert" color="error">
          {error}
        </Typography>
      )}
      {target && (
        <Button
          variant="outlined"
          onClick={() => {
            try {
              requestMove(student.uid, target === "leave" ? null : target);
              setTarget("");
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : "提交失败，请重试。");
            }
          }}
        >
          提交申请
        </Button>
      )}
    </Stack>
  );
}

function ReadingList({ student }: { student: Student }) {
  const state = useSchools();
  const entries = state.items
    .map((item) => ({ item, access: readingAccess(state, student, item) }))
    .filter((row) => row.access !== "hidden");
  return (
    <Stack spacing={1}>
      <Typography variant="h5" component="h1" fontWeight={650}>
        可阅读内容
      </Typography>
      <Typography color="text.secondary" variant="body2">
        本地预览仅展示可见范围与阅读权限。
      </Typography>
      {entries.length === 0 && <Typography>暂无可阅读内容</Typography>}
      {entries.map(({ item, access }) => (
        <Stack
          key={item.id}
          direction="row"
          alignItems="baseline"
          justifyContent="space-between"
          gap={2}
          sx={{ borderTop: 1, borderColor: "divider", pt: 1 }}
        >
          <Typography>{item.title}</Typography>
          <Typography
            color={access === "trial" ? "text.secondary" : "primary"}
            variant="body2"
            flexShrink={0}
          >
            {access === "trial" ? "试读" : "可读"}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

function CommunityList({ student }: { student: Student }) {
  const state = useSchools();
  const { boards, shop } = communityViewFor(state, student);
  return (
    <Stack spacing={1}>
      <Typography variant="h5" component="h1" fontWeight={650}>
        社区板块
      </Typography>
      <Stack direction="row" flexWrap="wrap" columnGap={2} rowGap={0.75} color="text.secondary">
        {boards.map((board) => (
          <span key={board.id}>{board.zh}</span>
        ))}
        {!boards.length && "暂无可见板块"}
      </Stack>
      {shop && (
        <>
          <Typography variant="h5" component="h2" fontWeight={650} pt={2}>
            商店
          </Typography>
          <Stack direction="row" flexWrap="wrap" columnGap={2} rowGap={0.75} color="text.secondary">
            {shop.categories.map((c) => (
              <span key={c.id}>{c.name}</span>
            ))}
            {!shop.categories.length && "暂无可见品类"}
          </Stack>
          {shop.items.map((item) => (
            <Typography key={item.id} sx={{ pt: 1, borderTop: 1, borderColor: "divider" }}>
              {item.name}
            </Typography>
          ))}
          {!shop.items.length && <Typography>暂无可见商品</Typography>}
        </>
      )}
    </Stack>
  );
}

function StudentPreview({ student }: { student: Student }) {
  const [tab, select] = useState(0);
  return (
    <>
      <Tabs
        value={tab}
        onChange={(_, next: number) => select(next)}
        aria-label="学生视角"
        sx={{ mb: 2.5, borderBottom: 1, borderColor: "divider" }}
      >
        <Tab label="主站" />
        <Tab label="社区" />
      </Tabs>
      {tab === 0 ? <ReadingList student={student} /> : <CommunityList student={student} />}
    </>
  );
}

export default function Registration() {
  const { schools, students } = useSchools();
  const [uid, setUid] = useState("");
  const student = students.find((s) => s.uid === uid);
  const code = location.pathname.split("/")[2];
  const school = student
    ? schools.find((s) => s.id === student.schoolId)
    : schools.find((s) => s.code === code && s.enabled);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100svh", overflowWrap: "anywhere" }}>
      <Stack
        component="header"
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{
          minHeight: { xs: 64, sm: 72 },
          px: "clamp(16px,4vw,56px)",
          bgcolor: "background.paper",
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Stack direction="row" alignItems="center" gap={1.25}>
          <Typography color="primary" fontWeight={650} fontSize={24}>
            無相
          </Typography>
          <Typography
            color="text.secondary"
            sx={{
              borderLeft: 1,
              borderColor: "divider",
              pl: 1.25,
              font: "11px/24px monospace",
              letterSpacing: ".115em",
            }}
          >
            SANSPHASE
          </Typography>
        </Stack>
        <Typography color="text.secondary" variant="body2">
          本地演示
        </Typography>
      </Stack>
      <Box
        component="main"
        sx={(theme) => ({
          flex: 1,
          px: "clamp(16px,4vw,56px)",
          pt: "clamp(40px,calc((100svh - 544px)/2),160px)",
          pb: 5,
          backgroundImage: `linear-gradient(125deg, transparent 57%, #8da3ec12 57% 70%, transparent 70%),linear-gradient(106deg,${theme.palette.primary.main}20,#8da3ec12 42%,transparent 78%)`,
          [narrow]: { pt: 3 },
        })}
      >
        <Box
          sx={{
            mx: "auto",
            maxWidth: 1056,
            display: "grid",
            alignItems: "start",
            gap: "clamp(32px,6vw,88px)",
            gridTemplateColumns: "minmax(0,1fr) minmax(304px,35.5%)",
            [narrow]: { maxWidth: 384, gridTemplateColumns: "minmax(0,1fr)", gap: 2.5 },
          }}
        >
          <Stack gap={2} sx={{ pt: "clamp(36px,5vw,68px)", [narrow]: { pt: 0, gap: 1.25 } }}>
            <Box sx={{ height: 3, width: 44, bgcolor: "primary.main" }} />
            <Typography
              component="h2"
              sx={{
                fontSize: "clamp(32px,3.65vw,52px)",
                lineHeight: 1.25,
                fontWeight: 650,
                letterSpacing: "-.035em",
                [narrow]: { fontSize: "clamp(24px,5.5vw,32px)" },
              }}
            >
              {school?.name ?? (student ? "普通用户" : "学校注册")}
              <Box component="span" display="block" color="primary.main">
                {student ? student.name : "学生专属入口"}
              </Box>
            </Typography>
            {student ? (
              <>
                <Typography color="text.secondary" role="status">
                  本地演示账号 · UID {uid}
                  {school?.free && " · 学校免费阅读已开启"}
                </Typography>
                {school && <ChangeSchool student={student} />}
              </>
            ) : (
              school && (
                <Typography
                  color="text.secondary"
                  sx={{
                    maxWidth: 462,
                    fontSize: "1rem",
                    lineHeight: 1.75,
                    [narrow]: { fontSize: ".875rem" },
                  }}
                >
                  注册后，账号将自动加入该校。请确认学校名称，部分内容会按学校的设置隐藏。
                </Typography>
              )
            )}
          </Stack>
          <Box
            sx={(theme) => ({
              bgcolor: "background.paper",
              minWidth: 0,
              border: 1,
              borderColor: "divider",
              borderTop: "2px solid",
              borderTopColor: "primary.light",
              borderRadius: "12px",
              p: "clamp(20px,2.6vw,28px)",
              boxShadow: `0 12px 32px ${theme.palette.mode === "dark" ? "#0003" : "#3156ff14"}`,
            })}
          >
            {student ? (
              <StudentPreview student={student} />
            ) : school ? (
              <Signup code={code} complete={setUid} />
            ) : (
              <Stack gap={1.5} role="alert">
                <Typography variant="h5" component="h1">
                  注册链接不可用
                </Typography>
                <Typography color="text.secondary">请向学校获取最新的注册链接。</Typography>
              </Stack>
            )}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
