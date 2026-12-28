import { z } from 'zod'

/**
 * `z.object` that keeps advertising `additionalProperties: false` in
 * `tools/list`. zod 4 omits it for input schemas; unknown keys are still
 * stripped, not rejected.
 */
export const object = <S extends z.ZodRawShape>(shape: S) => z.object(shape).meta({ additionalProperties: false })
