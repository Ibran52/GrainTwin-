import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import type { Telemetry } from "../services/api";

type ConnectionStatus = "connecting" | "connected" | "disconnected";

export interface RealtimeRiskAssessment {
  cycleId: string;
  category: "Safe" | "Moderate" | "High" | "Critical" | "Insufficient Data";
  reasons: string[];
  receivedAt: number;
}

interface RealtimeState {
  status: ConnectionStatus;
  riskAssessment: RealtimeRiskAssessment | null;
}

interface RealtimeOptions {
  siloIds: string[];
  cycleId?: string;
  cycleSiloId?: string;
}

function isTelemetry(value: unknown): value is Telemetry {
  return typeof value === "object"
    && value !== null
    && "messageId" in value
    && "siloId" in value
    && "cycleId" in value
    && "timestamp" in value;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function useBackendRealtime({ siloIds, cycleId, cycleSiloId }: RealtimeOptions): RealtimeState {
  const queryClient = useQueryClient();
  const [connection, setConnection] = useState<{ scope: string; status: ConnectionStatus }>({
    scope: "",
    status: "disconnected",
  });
  const [riskState, setRiskState] = useState<{ scope: string; assessment: RealtimeRiskAssessment } | null>(null);
  const siloScope = JSON.stringify([...new Set(siloIds)].sort());
  const roomScope = useMemo(() => {
    const accessibleSilos = JSON.parse(siloScope) as string[];
    if (cycleId && cycleSiloId && accessibleSilos.includes(cycleSiloId)) {
      return JSON.stringify({ cycleId, cycleSiloId });
    }
    return JSON.stringify({ siloIds: accessibleSilos });
  }, [cycleId, cycleSiloId, siloScope]);
  const roomConfiguration = JSON.parse(roomScope) as { siloIds?: string[]; cycleId?: string; cycleSiloId?: string };
  const hasRooms = Boolean(roomConfiguration.cycleId || roomConfiguration.siloIds?.length);
  const visibleStatus = hasRooms
    ? connection.scope === roomScope ? connection.status : "connecting"
    : "disconnected";

  useEffect(() => {
    const rooms = JSON.parse(roomScope) as { siloIds?: string[]; cycleId?: string; cycleSiloId?: string };
    if (!rooms.cycleId && !rooms.siloIds?.length) {
      return;
    }

    const socket = io(import.meta.env.VITE_SOCKET_URL ?? "http://127.0.0.1:3000", {
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 15_000,
    });

    const joinRooms = () => {
      setConnection({ scope: roomScope, status: "connected" });
      if (rooms.cycleId && rooms.cycleSiloId) {
        socket.emit("room:join", { cycleId: rooms.cycleId });
        return;
      }
      rooms.siloIds?.forEach((siloId) => socket.emit("room:join", { siloId }));
    };
    const onConnect = () => {
      joinRooms();
    };
    const onDisconnect = () => setConnection({ scope: roomScope, status: "disconnected" });
    const onConnectError = () => setConnection({ scope: roomScope, status: "disconnected" });
    const onReconnectAttempt = () => setConnection({ scope: roomScope, status: "connecting" });
    const onTelemetry = (payload: unknown) => {
      if (!isTelemetry(payload)) return;
      const inScope = rooms.cycleId
        ? payload.cycleId === rooms.cycleId && payload.siloId === rooms.cycleSiloId
        : rooms.siloIds?.includes(payload.siloId);
      if (inScope) void queryClient.invalidateQueries({ queryKey: ["telemetry"] });
    };
    const onRisk = (payload: unknown) => {
      if (!isRecord(payload)) return;
      if (rooms.cycleId && "cycleId" in payload && payload.cycleId !== rooms.cycleId) return;
      const risk = isRecord(payload.risk) ? payload.risk : payload;
      if (rooms.cycleId && payload.cycleId === rooms.cycleId
        && "category" in risk && typeof risk.category === "string"
        && "reasons" in risk && isStringArray(risk.reasons)) {
        const categories: RealtimeRiskAssessment["category"][] = [
          "Safe", "Moderate", "High", "Critical", "Insufficient Data",
        ];
        const category = categories.find((item) => item === risk.category);
        if (category) {
          setRiskState({
            scope: roomScope,
            assessment: {
              cycleId: rooms.cycleId,
              category,
              reasons: risk.reasons,
              receivedAt: Date.now(),
            },
          });
        }
      }
      void queryClient.invalidateQueries({ queryKey: ["alerts"] });
      void queryClient.invalidateQueries({ queryKey: ["secondary-analysis"] });
    };
    const onSecondaryAnalysis = (payload: unknown) => {
      if (rooms.cycleId && typeof payload === "object" && payload !== null
        && "cycleId" in payload && payload.cycleId !== rooms.cycleId) return;
      void queryClient.invalidateQueries({ queryKey: ["secondary-analysis"] });
    };
    const onActuatorAcknowledgement = () => {
      void queryClient.invalidateQueries({ queryKey: ["actuator-command"] });
    };
    const onForecastUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ["forecasts"] });
    };
    const onDeviceStatus = () => {
      void queryClient.invalidateQueries({ queryKey: ["devices"] });
    };
    const onAlertUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ["alerts"] });
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.io.on("reconnect_attempt", onReconnectAttempt);
    socket.on("sensor:update", onTelemetry);
    socket.on("storage:risk", onRisk);
    socket.on("secondary-analysis:updated", onSecondaryAnalysis);
    socket.on("actuator:acknowledgement", onActuatorAcknowledgement);
    socket.on("forecast:updated", onForecastUpdated);
    socket.on("device:status", onDeviceStatus);
    socket.on("alert:updated", onAlertUpdated);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.io.off("reconnect_attempt", onReconnectAttempt);
      socket.off("sensor:update", onTelemetry);
      socket.off("storage:risk", onRisk);
      socket.off("secondary-analysis:updated", onSecondaryAnalysis);
      socket.off("actuator:acknowledgement", onActuatorAcknowledgement);
      socket.off("forecast:updated", onForecastUpdated);
      socket.off("device:status", onDeviceStatus);
      socket.off("alert:updated", onAlertUpdated);
      socket.disconnect();
    };
  }, [queryClient, roomScope]);

  return {
    status: visibleStatus,
    riskAssessment: riskState?.scope === roomScope ? riskState.assessment : null,
  };
}
