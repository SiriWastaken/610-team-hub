"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

const Ctx = createContext<{ open: boolean; setOpen: (v: boolean) => void; paletteOpen: boolean; setPaletteOpen: (v: boolean) => void }>({
  open: false,
  setOpen: () => {},
  paletteOpen: false,
  setPaletteOpen: () => {},
});

export function NavStateProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  return <Ctx value={{ open, setOpen, paletteOpen, setPaletteOpen }}>{children}</Ctx>;
}

export const useNavState = () => useContext(Ctx);
