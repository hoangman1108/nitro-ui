#include <NitroUINetworking/NitroUINetworkingAutolinking.hpp>
#include <NitroUIRuntimeNetworkingCxx/NetworkingModule.h>

void NitroUIRegisterNetworkingClasses(void) {
  margelo::nitro::networking::registerHybridClasses();
}
