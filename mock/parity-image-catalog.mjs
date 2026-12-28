// Exact public operation versions and schema from backend migration
// apps/workflows/src/database/migrations/1796515200010-add-image-operations.ts
// (b68832f). The modern local executor negotiates these only when it has a
// usable local image codec; the older CSV fixture remains unchanged.
export const maxImagePixels = 20_000_000
export const imageOperations = [
  {
    id: '98c39e4e-aa98-45e2-b1d2-baa2d7403d13', code: 'resize', title: 'Resize', version: 1,
    input_kind: 'IMAGE', output_kind: 'IMAGE', description: 'Fit inside the bounds without cropping or enlarging. Output PNG.',
    parameter_contract: { type: 'object', required: ['max_width', 'max_height'], properties: {
      max_width: { type: 'integer', minimum: 1, maximum: maxImagePixels },
      max_height: { type: 'integer', minimum: 1, maximum: maxImagePixels },
    }, additionalProperties: false },
  },
  {
    id: '7e36fa68-73e4-4d05-b0e6-587e53dd8ffe', code: 'export', title: 'Export image', version: 1,
    input_kind: 'IMAGE', output_kind: 'IMAGE', description: 'Export PNG or JPEG. Quality is required for JPEG only. Transparent pixels use a white JPEG background.',
    parameter_contract: { type: 'object', required: ['format'], properties: {
      format: { enum: ['PNG', 'JPEG'] }, quality: { type: 'integer', minimum: 1, maximum: 100 },
    }, additionalProperties: false, if: { properties: { format: { const: 'JPEG' } } }, then: { required: ['quality'] }, else: { not: { required: ['quality'] } } },
  },
]

export function invalidImageParameters(operation, parameters) {
  const invalid = Object.keys(parameters).filter(key => !Object.hasOwn(operation.parameter_contract.properties, key))
  const validInteger = (value,max) => Number.isInteger(value) && value>=1 && value<=max
  if (operation.code==='resize') {
    for (const key of ['max_width','max_height']) if (!validInteger(parameters[key],maxImagePixels)) invalid.push(key)
  } else {
    if (!['PNG','JPEG'].includes(parameters.format)) invalid.push('format')
    if (parameters.format==='JPEG' ? !validInteger(parameters.quality,100) : Object.hasOwn(parameters,'quality')) invalid.push('quality')
  }
  return [...new Set(invalid)]
}
