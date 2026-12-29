import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { parseSchoolPages } from "./school-navigation";

// This header is replaced by the main server after checking the reader's session.
// React cache shares this value only within the current render.
export const getSchoolPages = cache(async () =>
  parseSchoolPages((await headers()).get("x-sansphase-school-pages")));
