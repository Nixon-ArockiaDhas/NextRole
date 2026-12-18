import { configureStore, createSlice, nanoid, type PayloadAction } from "@reduxjs/toolkit";
import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

export type NotificationKind = "success" | "error" | "info";
type Notification = { id: string; message: string; kind: NotificationKind };
const notifications = createSlice({
  name: "notifications",
  initialState: [] as Notification[],
  reducers: {
    notificationAdded: {
      prepare: (message: string, kind: NotificationKind) => ({ payload: { id: nanoid(), message, kind } }),
      reducer: (state, { payload }: PayloadAction<Notification>) =>
        [...state.filter(item => item.message !== payload.message), payload].slice(-4),
    },
    notificationRemoved: (state, action: PayloadAction<string>) => state.filter(item => item.id !== action.payload),
  },
});
export const { notificationAdded, notificationRemoved } = notifications.actions;

export type EngineStatus = { state: string; models: { name: string; available: boolean }[] };
export const engineApi = createApi({
  reducerPath: "engineApi",
  baseQuery: fetchBaseQuery({ baseUrl: "/api/", credentials: "same-origin", cache: "no-store", timeout: 15000 }),
  keepUnusedDataFor: 30,
  endpoints: builder => ({ engineStatus: builder.query<EngineStatus, void>({ query: () => "ai/status" }) }),
});
export const { useLazyEngineStatusQuery } = engineApi;

// Called by the provider per request/browser tree; never export a singleton store.
const navigation = createSlice({name:"navigation",initialState:false,reducers:{navigationStarted:()=>true,navigationFinished:()=>false}});
export const {navigationStarted,navigationFinished}=navigation.actions;

export function makeStore() {
  return configureStore({
    reducer: { navigation:navigation.reducer, notifications: notifications.reducer, [engineApi.reducerPath]: engineApi.reducer },
    middleware: getDefaultMiddleware => getDefaultMiddleware().concat(engineApi.middleware),
    devTools: process.env.NODE_ENV !== "production",
  });
}
export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];
