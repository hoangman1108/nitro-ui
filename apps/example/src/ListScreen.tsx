import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { List, ListDataSource, type ListItem, type ListRenderers, TapGestureRecognizer, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Text } from './Text'

const RowColorContext = createContext(true)
const ExpandedRowsContext = createContext(false)
type RowTypes = { row: { title: string }; header: { title: string } }
const items: readonly ListItem<RowTypes>[] = Array.from({ length: 1000 }, (_, index) => ({
  key: `${index + 1}`,
  type: 'row',
  data: { title: `List item ${index + 1}` },
}))
const fewerItems = items.slice(0, 100)

type ListRowProps = {
  item: string
  index: number
}

function ListRow({ item, index }: ListRowProps) {
  const blueRows = useContext(RowColorContext)
  const expandedRows = useContext(ExpandedRowsContext)
  const backgroundColor = blueRows ? 'rgba(30, 110, 255, 0.12)' : 'rgba(255, 140, 0, 0.14)'
  const colorName = blueRows ? 'Blue' : 'Orange'
  const addedLines = expandedRows ? 2 : 0
  const detailLineCount = index % 3 + addedLines
  const detailLines = Array.from({ length: detailLineCount }, (_, lineIndex) => {
    return <Text key={lineIndex}>{`Additional content line ${lineIndex + 1}`}</Text>
  })

  return (
    <View
      layout={{ paddingHorizontal: 16, paddingVertical: 8, marginBottom: 1 }}
      style={{ background: backgroundColor }}
    >
      <Text>{item}</Text>
      <Text>{`Index ${index} · ${colorName} context`}</Text>
      {detailLines}
    </View>
  )
}

const renderers: ListRenderers<RowTypes> = {
  row: ({ item, index }) => <ListRow item={item.data.title} index={index} />,
  header: ({ item }) => (
    <Text layout={{ padding: 16 }} style={{ background: 'rgba(60, 160, 60, 0.18)' }}>
      {item.data.title}
    </Text>
  ),
}

function MutationButton({ title, onPress }: { title: string; onPress: () => void }) {
  const gestures = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = onPress
    return [gesture]
  }, [onPress])
  return (
    <Text layout={{ padding: 10 }} gestureRecognizers={gestures}>
      {title}
    </Text>
  )
}

function createExampleDataSource() {
  const source = new ListDataSource<RowTypes>({
    isContentEqualByType: {
      row: (previous, next) => previous.data.title === next.data.title,
      header: (previous, next) => previous.data.title === next.data.title,
    },
  })
  source.replaceData(items)
  return source
}

export function ListScreen() {
  const insets = useSafeAreaInsets()
  const [blueRows, setBlueRows] = useState(true)
  const [showFewerItems, setShowFewerItems] = useState(false)
  const [expandedRows, setExpandedRows] = useState(false)
  const [horizontal, setHorizontal] = useState(false)
  const [centerRow, setCenterRow] = useState(false)
  const toggleAnchor = useCallback(() => setCenterRow(value => !value), [])
  const anchor = centerRow ? { type: 'row' as const, key: '50', alignment: 0.5 } : undefined
  const anchorLabel = centerRow ? 'Release row 50' : 'Center row 50'

  const [showIndicators, setShowIndicators] = useState<boolean | undefined>(undefined)
  const [dataSource, setDataSource] = useState(createExampleDataSource)
  const [refreshing, setRefreshing] = useState(false)
  const refreshRows = useCallback(() => {
    setRefreshing(true)
    requestAnimationFrame(() => {
      dataSource.replaceData(items)
      setShowFewerItems(false)
      setRefreshing(false)
    })
  }, [dataSource])
  const resetSource = useCallback(() => {
    const source = createExampleDataSource()
    setDataSource(source)
    setShowFewerItems(false)
  }, [])
  const subscribe = useCallback((notify: () => void) => dataSource.subscribe(notify), [dataSource])
  const getSnapshot = useCallback(() => dataSource.getSnapshot(), [dataSource])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)
  const nextInsertedId = useRef(0)
  const insertRow = useCallback(() => {
    const key = `inserted-${nextInsertedId.current}`
    nextInsertedId.current += 1
    dataSource.insertItem(0, { key: key, type: 'header', data: { title: 'Inserted header' } })
  }, [dataSource])
  const updateRow = useCallback(() => {
    if (dataSource.itemCount === 0) return
    const item = dataSource.getItem(0)
    dataSource.updateItem(0, { key: item.key, type: 'row', data: { title: 'Updated first item' } })
  }, [dataSource])
  const moveRow = useCallback(() => {
    if (dataSource.itemCount < 2) return
    dataSource.moveItem(0, 1)
  }, [dataSource])
  const removeRow = useCallback(() => {
    if (dataSource.itemCount === 0) return
    dataSource.removeItem(0)
  }, [dataSource])
  const rowCountLabel = showFewerItems ? 'Show 1,000 rows' : 'Show 100 rows'
  const expansionLabel = expandedRows ? 'Collapse rows' : 'Expand rows'
  const axisLabel = horizontal ? 'Scroll vertically' : 'Scroll horizontally'
  const sizeLabel = horizontal ? 'automatic item widths' : 'automatic row heights'
  const indicatorLabel = showIndicators === false ? 'Show indicators' : 'Hide indicators'
  const bottomPadding = horizontal ? 16 : insets.bottom + 16

  const toggleIndicators = useCallback(() => {
    setShowIndicators(value => value === false ? undefined : false)
  }, [])

  const toggleAxis = useCallback(() => {
    setHorizontal(value => value === false)
  }, [])

  const toggleRowColor = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => {
      setBlueRows(enabled => !enabled)
    }
    return [gesture]
  }, [])

  const toggleRowCount = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => {
      const next = showFewerItems ? items : fewerItems
      dataSource.replaceData(next, true)
      setShowFewerItems(enabled => !enabled)
    }
    return [gesture]
  }, [dataSource, showFewerItems])

  const toggleExpandedRows = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => {
      setExpandedRows(expanded => !expanded)
    }
    return [gesture]
  }, [])

  return (
    <RowColorContext.Provider value={blueRows}>
      <ExpandedRowsContext.Provider value={expandedRows}>
        <View
          layout={{
            flex: 1,
            paddingTop: insets.top,
            paddingRight: insets.right,
            paddingLeft: insets.left,
          }}
        >
          <View layout={{ padding: 16 }}>
            <Text>{`${snapshot.entries.length} rows · ${sizeLabel}`}</Text>
            <View layout={{ flexDirection: 'row', marginTop: 12 }}>
              <Text
                layout={{ padding: 12, marginRight: 12 }}
                style={{ background: 'rgba(120, 120, 128, 0.16)', cornerRadius: 6 }}
                gestureRecognizers={toggleRowColor}
              >
                Change row color
              </Text>
              <Text
                layout={{ padding: 12 }}
                style={{ background: 'rgba(120, 120, 128, 0.16)', cornerRadius: 6 }}
                gestureRecognizers={toggleRowCount}
              >
                {rowCountLabel}
              </Text>
            </View>
            <View layout={{ flexDirection: 'row', marginTop: 8, alignItems: 'center' }}>
              <Text
                layout={{ padding: 12 }}
                style={{ background: 'rgba(120, 120, 128, 0.16)', cornerRadius: 6 }}
                gestureRecognizers={toggleExpandedRows}
              >
                {expansionLabel}
              </Text>
              <MutationButton title={axisLabel} onPress={toggleAxis} />
            </View>
            <View layout={{ flexDirection: 'row' }}>
              <MutationButton title={indicatorLabel} onPress={toggleIndicators} />
              <MutationButton title={anchorLabel} onPress={toggleAnchor} />
            </View>
            <View layout={{ flexDirection: 'row', marginTop: 4 }}>
              <MutationButton title="Insert" onPress={insertRow} />
              <MutationButton title="Update" onPress={updateRow} />
              <MutationButton title="Move" onPress={moveRow} />
              <MutationButton title="Remove" onPress={removeRow} />
              <MutationButton title="Reset" onPress={resetSource} />
            </View>
          </View>
          <List
            dataSource={dataSource}
            renderers={renderers}
            refreshControl={horizontal ? undefined : { refreshing: refreshing, onRefresh: refreshRows }}
            horizontal={horizontal}
            anchorItem={anchor}
            showsVerticalScrollIndicator={showIndicators}
            showsHorizontalScrollIndicator={showIndicators}
            estimatedItemSize={horizontal ? 200 : undefined}
            contentPadding={{ top: 8, right: 16, bottom: bottomPadding, left: 16 }}
            layout={{ flex: horizontal ? 0 : 1, height: horizontal ? 160 : undefined }}
          />
        </View>
      </ExpandedRowsContext.Provider>
    </RowColorContext.Provider>
  )
}
