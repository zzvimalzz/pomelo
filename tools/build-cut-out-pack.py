# SPDX-License-Identifier: AGPL-3.0-or-later
"""Builds pomelo-cut-out.zip, the model Pomelo removes a background with: BiRefNet_lite as published for ONNX Runtime, changed to load faster and to need a quarter
of the memory and half the disk space. The mask is compared with that of the published model before the archive counts as built, which takes 7 GB of free memory.

usage: python tools/build-cut-out-pack.py <folder>      (with the onnxruntime of python/requirements.txt)
"""
import hashlib
import math
import os
import sys
import tempfile
import urllib.request
import zipfile

import numpy as np
import onnxruntime as ort
from google.protobuf import descriptor_pb2, descriptor_pool, message_factory

MODEL = ("https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model.onnx",
         "5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333")
LICENCE = ("https://raw.githubusercontent.com/ZhengPeng7/BiRefNet/2713d1293ce8a923d5878f1f30177b78770bf24c/LICENSE", "92a7089e0915fc32bc40067560b398f1e6a7a5958abd7d04eda393629a5acefb")
NOTICE = """model.onnx is BiRefNet_lite by Peng Zheng and others (https://github.com/ZhengPeng7/BiRefNet), under the MIT licence in LICENSE.txt.
It was made from the ONNX file at
%s
Its deformable convolutions are replaced by the operator that ONNX Runtime has for them, its constants are
worked out in advance, the steps that cut the picture into parts are joined and its weights are stored in half precision.
""" % MODEL[0]
NAME = "pomelo-cut-out.zip"
OPSET = 19                         # the first with DeformConv
SIDE = 1024                        # pixels; the model takes a square of this size
FLOAT, INT64, HALF = 1, 7, 10      # TensorProto.DataType
SAME = 0.02                        # how far a pixel of the mask, from 0 to 1, may be from the published model's

# The part of ONNX's file format that is changed here. Protobuf carries what is not named along as it is.
FIELDS = {
    "Tensor": [("dims", 1, "int64", True), ("data_type", 2, "int32", False), ("name", 8, "string", False), ("raw_data", 9, "bytes", False)],
    "Attribute": [("name", 1, "string", False), ("i", 3, "int64", False), ("ints", 8, "int64", True), ("type", 20, "int32", False)],
    "Node": [("input", 1, "string", True), ("output", 2, "string", True), ("name", 3, "string", False), ("op_type", 4, "string", False), ("attribute", 5, "Attribute", True)],
    "Output": [("name", 1, "string", False)],
    "Graph": [("node", 1, "Node", True), ("initializer", 5, "Tensor", True), ("output", 12, "Output", True), ("value_info", 13, "Output", True)],
    "Opset": [("domain", 1, "string", False), ("version", 2, "int64", False)],
    "Model": [("ir_version", 1, "int64", False), ("graph", 7, "Graph", False), ("opset_import", 8, "Opset", True)],
}


def messages():
    kind = descriptor_pb2.FieldDescriptorProto
    file = descriptor_pb2.FileDescriptorProto(name="cut_out.proto", package="cut_out", syntax="proto2")
    for name, fields in FIELDS.items():
        message = file.message_type.add(name=name)
        for field, number, of, repeated in fields:
            made = message.field.add(name=field, number=number, label=kind.LABEL_REPEATED if repeated else kind.LABEL_OPTIONAL)
            if of in FIELDS:
                made.type, made.type_name = kind.TYPE_MESSAGE, ".cut_out." + of
            else:
                made.type = getattr(kind, "TYPE_" + of.upper())
    pool = descriptor_pool.DescriptorPool()
    pool.AddSerializedFile(file.SerializeToString())
    return {name: message_factory.GetMessageClass(pool.FindMessageTypeByName("cut_out." + name)) for name in FIELDS}


ONNX = messages()


def node(op_type, name, inputs, outputs, **attributes):
    made = ONNX["Node"](op_type=op_type, name=name, input=inputs, output=outputs)
    for key, value in attributes.items():
        made.attribute.append(ONNX["Attribute"](name=key, type=7, ints=value) if isinstance(value, list) else ONNX["Attribute"](name=key, type=2, i=value))
    return made


def load(path):
    with open(path, "rb") as file:
        return ONNX["Model"].FromString(file.read())


def save(model, nodes, weights, path):
    """The model with those of the nodes that its output needs, and the weights they use."""
    needed, kept = {o.name for o in model.graph.output}, []
    for n in reversed(nodes):
        if needed.intersection(n.output):
            kept.append(n)
            needed.update(n.input)
    nodes = kept[::-1]
    used = {name for n in nodes for name in n.input}
    weights = [w for w in weights if w.name in used]
    nodes, weights = [ONNX["Node"].FromString(n.SerializeToString()) for n in nodes], [ONNX["Tensor"].FromString(w.SerializeToString()) for w in weights]
    for field in ("node", "initializer", "value_info"):
        model.graph.ClearField(field)
    model.graph.node.extend(nodes)
    model.graph.initializer.extend(weights)
    del model.opset_import[:]
    model.opset_import.append(ONNX["Opset"](domain="", version=OPSET))
    model.ir_version = 9
    with open(path, "wb") as file:
        file.write(model.SerializeToString(deterministic=True))


def use_deform_conv(source, target):
    """The export spells a deformable convolution out as gathers of up to 784 MB each. The operator takes the same input, offsets, mask and weights."""
    model = load(source)
    shapes = {w.name: w.dims for w in model.graph.initializer}
    by_name = {n.name: n for n in model.graph.node}
    nodes = []
    for n in model.graph.node:
        if n.name.endswith("/atrous_conv/Conv"):
            block, size = n.name[:-len("Conv")], shapes[n.input[1]][2]
            offsets = by_name[block + "offset_conv/Conv"]
            n = node("DeformConv", block + "DeformConv", [offsets.input[0], n.input[1], offsets.output[0], "", block + "Mul_output_0"], n.output,
                     kernel_shape=[size, size], pads=[size // 2] * 4, strides=[1, 1], dilations=[1, 1], group=1, offset_group=1)
        nodes.append(n)
    save(model, nodes, model.graph.initializer, target)


def cut_at_once(source, target):
    """The export cuts the picture into up to 1024 parts one by one and stacks them, column after column, which takes 2 s to load."""
    model = load(source)
    made = {name: n for n in model.graph.node for name in n.output}
    weights, nodes = list(model.graph.initializer), []

    def shape(name, *sides):
        weights.append(ONNX["Tensor"](name=name, dims=[len(sides)], data_type=INT64, raw_data=np.array(sides, np.int64).tobytes()))
        return name

    for n in model.graph.node:
        part = made.get(n.input[0]) if n.op_type == "Concat" else None
        if part is None or part.op_type != "Unsqueeze":
            nodes.append(n)
            continue
        picture = made[made[part.input[0]].input[0]].input[0]
        along = math.isqrt(len(n.input))
        side = SIDE // along
        nodes += [
            node("Reshape", n.name + "/cut", [picture, shape(n.name + "/grid", 3, along, side, along, side)], [n.name + "/parts"]),
            node("Transpose", n.name + "/order", [n.name + "/parts"], [n.name + "/ordered"], perm=[3, 1, 0, 2, 4]),
            node("Reshape", n.name + "/stack", [n.name + "/ordered", shape(n.name + "/stacked", 1, 3 * along * along, side, side)], n.output),
        ]
    save(model, nodes, weights, target)


def session(path, optimised=None):
    options = ort.SessionOptions()
    options.log_severity_level = 3
    options.enable_cpu_mem_arena = options.enable_mem_pattern = False
    if optimised:
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC      # a higher level writes operators for this processor only
        options.optimized_model_filepath = optimised
    return ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])


def halve(source, target):
    model = load(source)
    casts = []
    for w in model.graph.initializer:
        if w.data_type != FLOAT or len(w.dims) < 2:
            continue
        with np.errstate(over="ignore"):
            half = np.frombuffer(w.raw_data, np.float32).astype(np.float16)
        if np.isfinite(half).all():
            casts.append(node("Cast", w.name + "/Cast", [w.name + "/half"], [w.name], to=FLOAT))
            w.name, w.data_type, w.raw_data = w.name + "/half", HALF, half.tobytes()
    save(model, casts + list(model.graph.node), model.graph.initializer, target)


def mask(path):
    """What a model makes of a disc before a slope of grey."""
    y, x = np.mgrid[0:SIDE, 0:SIDE].astype(np.float32) / SIDE
    disc = (x - 0.45) ** 2 + (y - 0.55) ** 2 < 0.06
    picture = np.where(disc, [[[0.9]], [[0.3]], [[0.2]]], 0.2 + 0.5 * x)[None].astype(np.float32)
    normal = (picture - np.array([0.485, 0.456, 0.406]).reshape(3, 1, 1)) / np.array([0.229, 0.224, 0.225]).reshape(3, 1, 1)
    out = session(path).run(None, {"input_image": normal.astype(np.float32)})[0].squeeze()
    return 1 / (1 + np.exp(-out)), disc


def fetch(source, path):
    url, sha256 = source
    urllib.request.urlretrieve(url, path)
    with open(path, "rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != sha256:
            sys.exit("%s does not match its checksum" % url)


def build(folder, work):
    published, deform, folded, cut, model, licence = (os.path.join(work, name) for name in ("published.onnx", "deform.onnx", "folded.onnx", "cut.onnx", "model.onnx", "LICENSE.txt"))
    fetch(MODEL, published)
    fetch(LICENCE, licence)
    use_deform_conv(published, deform)
    session(deform, folded)
    cut_at_once(folded, cut)
    halve(cut, model)

    (before, disc), (after, _) = mask(published), mask(model)
    apart = float(np.abs(before - after).max())
    if apart > SAME or np.mean((after > 0.5) == disc) < 0.98:
        sys.exit("The changed model does not give the mask of the published one (%.3f apart)" % apart)

    os.makedirs(folder, exist_ok=True)
    target = os.path.join(folder, NAME)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        # A fixed date, so that the same model gives the same archive.
        for name, path in (("model.onnx", model), ("LICENSE.txt", licence)):
            with open(path, "rb") as file:
                archive.writestr(zipfile.ZipInfo(name), file.read(), zipfile.ZIP_DEFLATED)
        archive.writestr(zipfile.ZipInfo("NOTICE.txt"), NOTICE, zipfile.ZIP_DEFLATED)
    with open(target, "rb") as file:
        sha256 = hashlib.file_digest(file, "sha256").hexdigest()
    with open(os.path.join(folder, "SHA256SUMS.txt"), "w", newline="\n") as file:
        file.write("%s  %s\n" % (sha256, NAME))
    print("%s\nsize %d  sha256 %s  masks at most %.4f apart" % (target, os.path.getsize(target), sha256, apart))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="pomelo-cut-out-pack-") as work:
        build(sys.argv[1], work)
