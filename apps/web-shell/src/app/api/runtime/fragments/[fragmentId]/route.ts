import { runtimeFragmentHandler } from "@pactor-app/shell/server/routes";
import { withKvRoute } from "../../../../../backend/kv-route";

export const GET = withKvRoute(runtimeFragmentHandler);
