import { test } from "bun:test";
import { nativeSchemaJourney } from "./journey";

test("native Gateway and SDK resolve input-dependent DTOs and seal them against schema drift", () =>
    nativeSchemaJourney());
