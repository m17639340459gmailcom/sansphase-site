import { useState } from "react";
import { Box, Card, Checkbox, FormControlLabel, Stack, Typography } from "@mui/material";
import { useNotify } from "react-admin";
import { createSchoolApi, type SchoolCatalog } from "./api.ts";
import { productParentBlock, type CommunityBlock, type School } from "./model.ts";
import { PolicyActions } from "./policy.tsx";
import { LoadSchools, useSchools } from "./management.tsx";

declare const __SANSPHASE_ADMIN_PREVIEW__: boolean;

const options = {
  display: "grid",
  gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(4, 1fr)" },
  "& input": { scrollMarginBlock: "80px" },
  mt: 1,
};

async function loadCatalog(signal: AbortSignal): Promise<SchoolCatalog> {
  if (__SANSPHASE_ADMIN_PREVIEW__) return (await import("./community.ts")).communityPreview;
  return createSchoolApi().community(signal);
}

export function SchoolCommunityPolicy({ school }: { school: School }) {
  return (
    <LoadSchools load={loadCatalog}>
      {(catalog) => <CommunityForm school={school} catalog={catalog} />}
    </LoadSchools>
  );
}

function CommunityForm({ school, catalog }: { school: School; catalog: SchoolCatalog }) {
  const notify = useNotify();
  const { save: submit, saving } = useSchools();
  const [edits, change] = useState(new Map<CommunityBlock, boolean>());
  const saved = new Set(school.community);
  const checked = (id: CommunityBlock) => edits.get(id) ?? saved.has(id);
  const hidden = checked("shop");

  function option(id: CommunityBlock, label: string, locked = false) {
    const product = id.startsWith("product:");
    return (
      <FormControlLabel
        key={id}
        label={label}
        disabled={locked || saving}
        sx={{ mr: 0, ml: -1.25, overflowWrap: "anywhere" }}
        slotProps={{ typography: { variant: product ? "body2" : "body1" } }}
        control={
          <Checkbox
            size={product ? "small" : "medium"}
            checked={locked || checked(id)}
            onChange={(_, selected) => {
              const next = new Map(edits);
              if (saved.has(id) === selected) next.delete(id);
              else next.set(id, selected);
              change(next);
            }}
          />
        }
      />
    );
  }

  async function save() {
    const next = new Set(school.community);
    for (const [id, selected] of edits) {
      if (selected) next.add(id);
      else next.delete(id);
    }
    await submit({ action: "community", schoolId: school.id, blocks: [...next] });
    change(new Map());
    notify("已保存" + school.name + "的社区权限", { type: "success" });
  }

  return (
    <Stack gap={2}>
      <Card component="section" sx={{ p: { xs: 2, md: 2.5 } }}>
        <Typography variant="h6">屏蔽社区板块</Typography>
        <Typography color="text.secondary" mt={0.5}>
          勾选后，本校学生看不到该板块和其中的帖子。未勾选的板块沿用原有权限。
        </Typography>
        <Box sx={options}>{catalog.boards.map((b) => option(`board:${b.id}`, b.zh))}</Box>
      </Card>
      <Card component="section">
        <Stack
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          alignItems={{ sm: "center" }}
          gap={1}
          sx={{ p: { xs: 2, md: 2.5 } }}
        >
          <Box>
            <Typography variant="h6">社区商店</Typography>
            <Typography color="text.secondary" mt={0.5} role="status">
              {hidden
                ? "整店已隐藏，重新开放时保留各品类、分组和单件商品的设置。"
                : "勾选品类会屏蔽整类商品。只想屏蔽某一件，直接勾选商品名即可。"}
            </Typography>
          </Box>
          <Box sx={{ flexShrink: 0 }}>{option("shop", "屏蔽整个商店")}</Box>
        </Stack>
        <Box sx={{ px: { xs: 2, md: 2.5 }, py: 2, borderTop: 1, borderColor: "divider" }}>
          <Typography fontWeight={600}>商品品类</Typography>
          <Box sx={{ ...options, rowGap: 1.5 }}>
            {catalog.shopTypes.map((c) => (
              <Box key={c.id} role="group" aria-label={c.name + "下的商品"} sx={{ minWidth: 0, pr: 1 }}>
                {option(`category:${c.id}`, c.name, hidden)}
                <Stack sx={{ ml: 1, pl: 2, borderLeft: 1, borderColor: "divider" }}>
                  {catalog.items
                    .filter((item) => item.cat === c.id)
                    .map((item) => {
                      const parent = productParentBlock(item, checked);
                      return (
                        <Box key={item.id}>
                          {option(`product:${item.id}`, item.name, parent !== null)}
                          {parent === "group" && (
                            <Typography component="div" variant="caption" color="text.secondary" ml={3.5}>
                              已随「{catalog.groups.find((g) => g.id === item.category)?.name}」屏蔽
                            </Typography>
                          )}
                        </Box>
                      );
                    })}
                </Stack>
              </Box>
            ))}
          </Box>
          {!!catalog.groups.length && (
            <>
              <Typography fontWeight={600} mt={1.5}>
                自定义分组
              </Typography>
              <Box sx={options}>{catalog.groups.map((c) => option(`category:${c.id}`, c.name, hidden))}</Box>
            </>
          )}
        </Box>
      </Card>
      <PolicyActions count={edits.size} save={save} reset={() => change(new Map())} />
    </Stack>
  );
}
