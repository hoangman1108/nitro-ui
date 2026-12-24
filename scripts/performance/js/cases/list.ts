import type * as ListDataSourceModule from '../../../../packages/nitro-ui-renderer/src/components/List/ListDataSource'
import type { ListItem } from '../../../../packages/nitro-ui-renderer/src/components/List/ListDataSource'
import type { JsPerformanceArea, JsPerformanceCase } from '../case'

type Types = { row: { title: string; revision: number } }
type Module = typeof ListDataSourceModule

const ROW_COUNTS = [1000, 10000]
// Sized so that the measured calls dominate process startup and row creation.
const REPLACED_ROWS = 1_000_000

function createRows(count: number, revision: number): ListItem<Types>[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `row-${index}`,
    type: 'row',
    data: { title: `Row ${index}`, revision: revision },
    height: 60,
  }))
}

/** Replaces the rows with equal content of another revision on each call. */
function replaceAlternately(source: ListDataSourceModule.ListDataSource<Types>, count: number): () => void {
  const even = createRows(count, 0)
  const odd = createRows(count, 1)
  source.replaceData(even)
  let turn = 0
  return () => {
    turn += 1
    const rows = turn % 2 === 0 ? even : odd
    source.replaceData(rows)
  }
}

const area: JsPerformanceArea<Module> = {
  module: 'packages/nitro-ui-renderer/src/components/List/ListDataSource.ts',
  cases: ROW_COUNTS.flatMap((count): JsPerformanceCase<Module>[] => [
    {
      // Every row gets a new version, as in a list without comparators.
      name: `replaceData, no comparator, ${count} rows`,
      calls: REPLACED_ROWS / count,
      prepare: (module) => {
        const source = new module.ListDataSource<Types>()
        return replaceAlternately(source, count)
      },
    },
    {
      // Every row keeps its version, as in a refetch that returns equal data.
      name: `replaceData, equal content, ${count} rows`,
      calls: REPLACED_ROWS / count,
      prepare: (module) => {
        const source = new module.ListDataSource<Types>({
          isContentEqualByType: { row: (previous, next) => previous.data.title === next.data.title },
        })
        return replaceAlternately(source, count)
      },
    },
  ]),
}

export default area
