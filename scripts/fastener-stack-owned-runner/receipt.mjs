export const sdkReturnValue = (job, label) => {
  const returnValue = job.result?.returnValue;
  if (typeof returnValue !== "string")
    throw new Error(`Public SDK result has no string returnValue for ${label}`);

  try {
    return JSON.parse(returnValue);
  } catch (error) {
    throw new Error(
      `Public SDK returnValue is not JSON for ${label}: ${String(error)}`,
      { cause: error }
    );
  }
};
