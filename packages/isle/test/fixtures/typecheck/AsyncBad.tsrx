export async function AsyncBad() @{
  <div>
    @try {
      const n: number = await Promise.resolve('x');
      <p>{n}</p>
    } @pending {
      <p>Loading</p>
    } @catch (error) {
      <p>{error.message}</p>
    }
  </div>
}
