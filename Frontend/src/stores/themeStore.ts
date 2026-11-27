import { create } from "zustand";

type Theme = "dark" | "light";

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const savedTheme = localStorage.getItem("graintwin_theme");

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: savedTheme === "light" ? "light" : "dark",
  setTheme: (theme) => {
    localStorage.setItem("graintwin_theme", theme);
    set({ theme });
  },
  toggleTheme: () => {
    const theme = get().theme === "dark" ? "light" : "dark";
    localStorage.setItem("graintwin_theme", theme);
    set({ theme });
  },
}));
