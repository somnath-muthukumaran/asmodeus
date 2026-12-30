// The shapes of the messages, as in the agreement between the apps.
import type { components } from "@asmodeus/contracts";

type Schemas = components["schemas"];
export type MessageAnswer = Schemas["MessageAnswer"];
export type MessageWork = Schemas["MessageWork"];
export type SortedWish = Schemas["SortedWish"];
export type TakeMessage = Schemas["TakeMessage"];
