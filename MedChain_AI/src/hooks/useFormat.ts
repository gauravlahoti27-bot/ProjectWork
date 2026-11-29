import { useMemo } from "react";
import { makeFormatters } from "../utils/format";
import { useAuth } from "./useAuth";

export const useFormat = () => {
  const { currency } = useAuth();
  return useMemo(() => makeFormatters(currency), [currency]);
};
