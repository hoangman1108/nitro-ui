#pragma once

#include <jsi/jsi.h>
#include <string>

namespace margelo::nitro::runtime {

using namespace facebook;

// An error's stack already starts with its name and message, so it is the whole text. A thrown value that isn't an
// error has no stack.
inline jsi::JSError withStackAsText(jsi::Runtime& runtime, const jsi::JSError& error) {
  const jsi::Value& value = error.value();
  std::string text = error.getMessage();
  if (value.isObject()) {
    jsi::Value stack = value.getObject(runtime).getProperty(runtime, "stack");
    if (stack.isString()) text = stack.getString(runtime).utf8(runtime);
  }
  return jsi::JSError(text, runtime, jsi::Value(runtime, value));
}

} // namespace margelo::nitro::runtime
