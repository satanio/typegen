// Stand-in for @tanstack/vue-query in the client tests. Like the real helpers these only
// return their argument; the signatures are a subset of the real ones (enough to type
// `queryFn`'s context), so the generated options are testable without Vue.
export const queryOptions = <T, K extends readonly unknown[]>(options: {
  queryKey: K
  queryFn: (context: { signal: AbortSignal }) => Promise<T>
}) => options

export const mutationOptions = <V, T, K extends readonly unknown[]>(options: {
  mutationKey: K
  mutationFn: (variables: V) => Promise<T>
}) => options
