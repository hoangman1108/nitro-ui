import { useCallback, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import type { TextInput as NativeTextInput } from '../../specs/TextInput/TextInput.nitro'
import { TextInputHost } from './TextInputHost'
import type { TextInputProps } from './TextInputProps'

/**
 * An editable input with an optional multiline mode.
 * Defaults to a height of 44 points, or 120 for multiline; layout props override it.
 * Unconstrained dimensions use the native content size.
 * Content is clipped by default; multiline inputs scroll within their bounds.
 * The ref exposes {@linkcode NativeTextInput}.
 * @see {@linkcode TextInputProps}
 */
export function TextInput(props: TextInputProps) {
  const { defaultValue, multiline = false, placeholder, onBeforeTextChange, onTextChanged, onSelectionChanged, ref, layout, ...viewProps } = props
  const observesSelection = onSelectionChanged !== undefined
  const inputRef = useRef<NativeTextInput | null>(null)
  const initialText = useRef(defaultValue ?? '')
  const initialMultiline = useRef(multiline)
  const committedProps = useRef(props)

  if (multiline !== initialMultiline.current) {
    throw new Error('Changing TextInput.multiline requires a new React key.')
  }

  const attachInput = useCallback((input: NativeTextInput | null) => {
    inputRef.current = input
    if (input === null) {
      return
    }
    const subscription = input.addOnTextChangedListener((change) => {
      committedProps.current.onTextChanged?.(change)
    })
    return () => {
      subscription.remove()
      inputRef.current = null
    }
  }, [])

  useLayoutEffect(() => {
    committedProps.current = props
  })

  useLayoutEffect(() => {
    const input = inputRef.current
    if (input === null) {
      return
    }
    input.setOnBeforeTextChange(onBeforeTextChange)
    return () => input.setOnBeforeTextChange(undefined)
  }, [onBeforeTextChange])

  useLayoutEffect(() => {
    if (observesSelection === false) {
      return
    }
    const input = inputRef.current
    if (input === null) {
      return
    }
    const subscription = input.addOnSelectionChangedListener((change) => {
      committedProps.current.onSelectionChanged?.(change)
    })
    return subscription.remove
  }, [observesSelection])

  useImperativeHandle(ref, () => {
    const input = inputRef.current
    if (input === null) {
      throw new Error('TextInput native view is not mounted.')
    }
    return input
  }, [])

  return (
    <TextInputHost
      {...viewProps}
      ref={attachInput}
      multiline={multiline}
      initialText={initialText.current}
      placeholder={placeholder}
      layout={{ height: multiline ? 120 : 44, overflow: 'hidden', ...layout }}
    />
  )
}
