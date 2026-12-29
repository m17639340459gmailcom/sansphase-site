import { createRoot } from "react-dom/client";
import { ThemeProvider, createTheme, CssBaseline } from "@mui/material";
import { consoleTheme } from "../theme.ts";
import Registration from "./registration.tsx";

const mode = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
createRoot(document.getElementById("root")!).render(
  <ThemeProvider theme={createTheme(consoleTheme(mode, true))}>
    <CssBaseline />
    <Registration />
  </ThemeProvider>,
);
